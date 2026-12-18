/**
 * Guards for the 2026-12-18 data-quality load-relief migrations
 * (99991797614104 .. 99991797614110). Assertions run over COMMENT-STRIPPED SQL,
 * because each migration's header quotes the very statements it replaces, so an
 * unstripped search would pass with the executable line gone.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase', 'migrations');
const sql = (name: string) =>
  readFileSync(join(dir, name), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');

const LOAD = sql('99991797614104_cron_load_relief.sql');
const CITY_LINK = sql('99991797614105_event_city_link_row_isolation.sql');
const SNAP = sql('99991797614106_health_signal_snapshots.sql');
const MKT = sql('99991797614108_marketplace_feed_presence.sql');
const HORIZON = sql('99991797614109_event_recurrence_horizon.sql');
const FILLS = sql('99991797614110_gap_fills_and_retirements.sql');

/** The stretch mapping, restated so its arithmetic is tested, not just present. */
function stretch(sched: string): string | null {
  const m = sched.match(/^(\d{1,2}) (\d{1,2}) (\S+ \S+ \S+)$/);
  if (!m) return null;
  const t = Number(m[2]) * 60 + Number(m[1]);
  if (t < 120 || t >= 390) return null;
  const t2 = 120 + (t - 120) * 3;
  return `${t2 % 60} ${Math.floor(t2 / 60)} ${m[3]}`;
}

describe('cron load relief (99991797614104)', () => {
  it('stretches [02:00, 06:30) by 3x and keeps order', () => {
    expect(LOAD).toContain('t2 := 120 + (t - 120) * 3;');
    expect(LOAD).toMatch(/if t < 120 or t >= 390 then return null; end if;/);
    const chain = [
      '5 3 * * *',
      '10 3 * * *',
      '15 3 * * *',
      '20 3 * * *',
      '35 3 * * *',
      '50 3 * * *',
    ];
    const mapped = chain.map((s) => stretch(s)!);
    const minutes = mapped.map((s) => {
      const [m, h] = s.split(' ').map(Number);
      return h * 60 + m;
    });
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
    expect(stretch('50 5 * * *')).toBe('30 13 * * *');
    // user-facing sends outside the window do not move
    expect(stretch('0 8 * * *')).toBeNull();
    expect(stretch('0 16 * * *')).toBeNull();
    // hour lists are left alone
    expect(stretch('0 6,7 * * 3')).toBeNull();
  });

  it('changes BOTH layers and logs every change (the reconciler makes the registry win)', () => {
    const fn = LOAD.slice(LOAD.indexOf('create or replace function public.cron_reschedule_logged'));
    expect(fn).toMatch(/update public\.admin_automations a\s+set schedule = p_schedule/);
    expect(fn).toMatch(/perform cron\.alter_job\(v_jobid, schedule => p_schedule\)/);
    expect(fn).toMatch(/insert into public\.cron_schedule_change_log/);
    // idempotent: a logged (jobname, reason) is never applied twice
    expect(fn).toMatch(
      /where l\.jobname = p_jobname and l\.reason = p_reason\) then\s+return false;/,
    );
  });

  it('restored rpc rows get a stored command so the reconciler can recreate them', () => {
    expect(LOAD).toMatch(/set action = jsonb_set\(a\.action, '\{command\}', to_jsonb\(r\.cmd\)\)/);
    expect(LOAD).toMatch(/raise exception 'P3 failed/);
  });

  it('P1 cannot pass vacuously: it requires a log row matching the live schedule', () => {
    expect(LOAD).toMatch(/l\.to_schedule = j\.schedule/);
  });
});

describe('event_city_link row isolation (99991797614105)', () => {
  it('wraps the per-row update in its own exception block and keeps the guard', () => {
    expect(CITY_LINK).toContain('exception when others then');
    expect(CITY_LINK).toContain("''blocked'', ''location_conflict''");
    expect(CITY_LINK).toMatch(/raise exception 'P2 failed: the location-consistency guard/);
  });
  it('runs a batch that fits its time limit', () => {
    expect(CITY_LINK).toContain('SELECT public.run_event_city_link(100)');
  });
});

describe('health snapshots (99991797614106)', () => {
  it('rotates by clock, so a probe that always times out cannot starve the rest', () => {
    expect(SNAP).toMatch(
      /extract\(epoch from now\(\)\)::bigint \/ 120\) % array_length\(v_names, 1\)/,
    );
  });
  it('keeps the last good result when a refresh fails', () => {
    const failBranch = SNAP.slice(SNAP.indexOf('exception when others then'));
    expect(failBranch.slice(0, 400)).not.toMatch(/result = /);
  });
  it('stops counting deliberately retracted coordinates as stuck', () => {
    expect(SNAP).toContain("v_a2 || ' and not retracted'");
  });
});

describe('marketplace presence (99991797614108)', () => {
  it('the absent sweep is inert until presence history is trusted', () => {
    expect(MKT).toMatch(/src\.first_stamp < now\(\) - interval '60 days'/);
    expect(MKT).toMatch(/src\.recent \* 2 >= active\.n/);
    expect(MKT).toMatch(/raise exception 'P1 failed: absent sweep would demote/);
  });
  it('the presence upsert dedupes ids within a batch', () => {
    expect(MKT).toContain('select distinct p_source_name, x from unnest(p_ids) x');
  });
  it('first-strike broken links are claimed from their own locked set, not an OR', () => {
    expect(MKT).toMatch(/pre_recheck AS MATERIALIZED/);
    expect((MKT.match(/FOR UPDATE OF l SKIP LOCKED/g) ?? []).length).toBe(2);
  });
});

describe('recurrence horizon (99991797614109)', () => {
  it('never VALIDATEs while holding the events lock', () => {
    expect(HORIZON).not.toMatch(/validate constraint/i);
    expect(HORIZON).toMatch(/set local lock_timeout = '5s'/);
  });
  it('the search indexer stops publishing unconfirmed rows', () => {
    expect(HORIZON).toContain("not in ('cancelled','completed','unconfirmed')");
  });
  it('re-publishes only when a source still lists the date', () => {
    expect(HORIZON).toMatch(/s\.last_seen_at > now\(\) - interval '30 days'/);
  });
  it('skips locked rows instead of waiting on them', () => {
    expect((HORIZON.match(/for update of e skip locked/g) ?? []).length).toBe(2);
  });
});

describe('gap fills and retirements (99991797614110)', () => {
  it('takes no ACCESS EXCLUSIVE lock on a hot table', () => {
    expect(FILLS).not.toMatch(/drop trigger/i);
    expect(FILLS).not.toMatch(/alter table public\.(events|venues|news_articles|personalities)/i);
  });
  it('timezone fill never overwrites and caps the search at 250 km', () => {
    expect(FILLS).toMatch(/where id = r\.id and nullif\(btrim\(timezone\), ''\) is null/);
    expect(FILLS).toContain('<= 250000');
    expect(FILLS).toMatch(/having count\(distinct n\.timezone\) = 1/);
  });
  it('series tag fill only touches events that have a tagged sibling', () => {
    expect(FILLS).toMatch(/and exists \(select 1 from public\.events s/);
    expect(FILLS).toContain('for update of e skip locked');
  });
});
