import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for 99991796153336: logo_quality_finish decides the autonomy case itself
// instead of opening a review row (and a review case) that autonomy closes a minute later.
const dir = join(process.cwd(), 'supabase/migrations');
const read = (re: RegExp) => {
  const f = readdirSync(dir).find((n) => re.test(n));
  return f ? readFileSync(join(dir, f), 'utf8').replace(/^\s*--.*$/gm, '') : '';
};
const sql = read(/_logo_quality_decide_inline\.sql$/);
const raw = readFileSync(
  join(dir, readdirSync(dir).find((n) => n.endsWith('_logo_quality_decide_inline.sql')) ?? ''),
  'utf8',
);
const autonomy = read(/_review_autonomy_pass\.sql$/);
const between = (a: string, b: string) => {
  const m = sql.match(new RegExp(`\\$${a}\\$([\\s\\S]*?)\\$${a}\\$;\\s*\\n\\s*${b}`));
  return m ? m[1] : '';
};
const from = between('a', 'v_to');
const to = between('b', 'v_hits');

describe('logo quality decides inline', () => {
  it('migration and anchors exist', () => {
    expect(sql).not.toBe('');
    expect(from).toContain("review_type='logo_quality'");
    expect(to).not.toBe('');
  });

  it('writes the exact job state the autonomy pass writes', () => {
    expect(autonomy).toContain("status='superseded', reason='auto_kept_current'");
    expect(to).toMatch(/update public\.logo_quality_jobs set status='superseded',reason='auto_kept_current'/);
  });

  it('leaves source-repair attempts (what autonomy skips) to the review row', () => {
    expect(autonomy).toContain('j.source_repair_attempted_at is not null and j.attempts<3');
    expect(to).toContain('and not (j.source_repair_attempted_at is not null and j.attempts<3) then');
  });

  it('opens the review row when autonomy is paused', () => {
    expect(to).toContain("a.slug='review_autonomy' and not a.enabled");
  });

  it('keeps the original review-row branch as the fallback', () => {
    expect(to).toContain(`elsif ${from.trim().replace(/^if /, '')}`);
    expect(to.trim().endsWith(from.trim().replace(/^if /, ''))).toBe(true);
  });

  it('patches exactly once and is idempotent', () => {
    expect(sql).toMatch(/if v_hits <> 1 then raise exception/);
    expect(sql).toMatch(/if position\('elsif not exists\(select 1 from public\.review_queue' in v_src\) > 0 then return; end if;/);
    // the marker is a comment inside the function body, so read the unstripped file
    expect(raw).toContain('-- decide_inline:v1 same outcome');
  });

  it('never writes a logo', () => {
    expect(to).not.toMatch(/logo_url/);
  });
});
