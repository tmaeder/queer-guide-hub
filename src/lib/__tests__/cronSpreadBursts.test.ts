/**
 * 999917980035331: the fixed-time jobs of hours 06, 07 and 10 are spread off
 * the quarter-hour bursts. These rules are what keeps the move safe: nothing
 * runs earlier than before, the jobs keep their order, and no two jobs that
 * shared a minute before are reordered.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SQL = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/999917980035331_cron_spread_quarter_hour_bursts.sql',
  ),
  'utf8',
);

type Move = { job: string; from: number; to: number; to5: number; heavy: boolean };
const toMin = (s: string) => {
  const [m, h] = s.split(' ');
  return Number(h) * 60 + Number(m);
};
const moves: Move[] = [
  ...SQL.matchAll(/^\s+\('([^']+)', '([^']+)', '([^']+)'\)[, ] --.*?(heavy)?$/gm),
].map((m) => ({
  job: m[1],
  from: toMin(m[2]),
  to: toMin(m[3]),
  to5: toMin(m[3]) % 5,
  heavy: m[4] === 'heavy',
}));

describe('cron burst spread', () => {
  it('parses every move', () => {
    expect(moves).toHaveLength(67);
  });

  it('never moves a job earlier, and by at most 30 minutes', () => {
    for (const m of moves) {
      expect(m.to, m.job).toBeGreaterThanOrEqual(m.from);
      expect(m.to - m.from, m.job).toBeLessThanOrEqual(30);
    }
  });

  it('keeps the relative order of every pair of moved jobs', () => {
    for (const a of moves)
      for (const b of moves)
        if (a.from < b.from) expect(a.to, `${a.job} before ${b.job}`).toBeLessThanOrEqual(b.to);
  });

  it('puts heavy jobs on quiet minutes, at least 4 minutes apart', () => {
    const heavy = moves.filter((m) => m.heavy).sort((a, b) => a.to - b.to);
    expect(heavy.length).toBeGreaterThan(20);
    for (const h of heavy) expect(h.to5, h.job).toBe(3);
    for (let i = 1; i < heavy.length; i++) {
      // Weekly jobs on different days may share; only daily ones must space out.
      expect(heavy[i].to - heavy[i - 1].to, heavy[i].job).toBeGreaterThanOrEqual(4);
    }
  });

  it('moves only jobs still on the schedule it was computed from', () => {
    expect(SQL).toMatch(/j\.jobname = r\.jobname and j\.schedule = r\.from_schedule/);
  });
});
