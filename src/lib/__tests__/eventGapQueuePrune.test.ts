/**
 * Guard for 99991797076856: the throttled enrollment branch of
 * claim_event_gaps() prunes up to 2,000 unleased queue rows the candidate
 * scan can never pick, using the scan's own predicate extracted from the live
 * body, and the migration clears the existing backlog once. Measured on prod:
 * image 10,176 -> 3,891 rows, content 22,701 -> 10,945; a throttled claim
 * 1.9 s afterwards. Comment lines are stripped from the migration.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991797076856_event_gap_queue_prune_ineligible.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('event gap queue prune', () => {
  it('derives the prune predicate from the live candidate CTE, not a copy', () => {
    expect(patch).toContain(
      String.raw`'where q\.lane=p_lane and (.*?)\n     and \(p_event_ids is null or e\.id=any\(p_event_ids\)\)\n   order by'`,
    );
    expect(patch).toMatch(/if v_pred is null then\s*raise exception/);
    expect(patch).toMatch(
      /= 0 then\s*raise exception 'claim_event_gaps: candidate timing filter not found'/,
    );
    expect(patch).toMatch(/if v_pred ~ '\\mq\\\.' then\s*raise exception/);
  });

  it('prunes only unleased rows, never for explicit ids, at most 2,000 per pass', () => {
    expect(patch).toContain(String.raw`where dq.lane=p_lane and p_event_ids is null\n`);
    expect(patch).toContain(
      String.raw`where x.lane=p_lane and coalesce(x.lease_until,''-infinity'')<now()\n`,
    );
    expect(patch).toContain(
      String.raw`not exists(select 1 from public.events e where e.id=x.event_id and '`,
    );
    expect(patch).toContain(String.raw`limit 2000);\n`);
  });

  it('places the prune inside the throttled enrollment branch', () => {
    expect(patch).toContain(
      String.raw`v_anchor := E' if not p_dry_run and v_enroll then\n   insert into public.event_gap_queue as q(event_id,lane,input_hash)';`,
    );
    expect(patch).toMatch(
      /<> 1 then\s*raise exception 'claim_event_gaps: enrollment anchor does not occur exactly once/,
    );
    expect(verify).toMatch(
      /position\('delete from public\.event_gap_queue dq' in v_src\)\s*< position\('if not p_dry_run and v_enroll then' in v_src\) then\s*raise exception/,
    );
  });

  it('clears the existing backlog once, for both lanes, with the same predicate', () => {
    expect(patch).toContain("for v_lane in select unnest(array['image', 'content']) loop");
    expect(patch).toContain("replace(v_pred, 'p_lane', quote_literal(v_lane))");
    expect(patch).toContain(`and coalesce(dq.lease_until, ''-infinity'') < now()`);
  });

  it('fails the migration if the live body does not prune', () => {
    expect(verify).toMatch(
      /position\('limit 2000\);' in v_src\) = 0 then\s*raise exception 'claim_event_gaps does not prune ineligible queue rows'/,
    );
  });
});
