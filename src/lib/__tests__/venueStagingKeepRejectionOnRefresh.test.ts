import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218194231: a source refresh (source-foursquare runs in refresh
 * mode with 'rejected' among the dispositions it may reopen) must not turn a
 * rejected venue staging row back into a 'pending' row that nothing will ever
 * process. The trigger keeps such a row closed; the repair restores the
 * disposition that goes with each row's existing verdict and changes no
 * verdict. Comment lines are stripped so the header cannot satisfy an
 * assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218194231_venue_staging_keep_rejection_on_refresh.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const fn = sql.slice(
  sql.indexOf('create or replace function api_private.keep_staging_verdict_on_reopen'),
  sql.indexOf('revoke all on function'),
);
const trigger = sql.slice(
  sql.indexOf('create trigger keep_staging_verdict_on_reopen'),
  sql.indexOf("select set_config('app.ingestion_defer_dispatch'"),
);
const repairAB = sql.slice(
  sql.indexOf("select set_config('app.ingestion_defer_dispatch'"),
  sql.indexOf("set disposition = 'skipped'"),
);
const repairC = sql.slice(
  sql.indexOf("set disposition = 'skipped'") - 400,
  sql.indexOf('do $verify$'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('venue staging: a refresh keeps a rejected row closed', () => {
  it('restores the old disposition, error and processed_at for a rejected verdict', () => {
    expect(fn).toMatch(/new\.review_status = 'rejected'/);
    expect(fn).toMatch(
      /new\.ai_validation_status = 'rejected'\s+and new\.review_status is distinct from 'approved'/,
    );
    expect(fn).toContain('new.disposition := old.disposition;');
    expect(fn).toContain('new.error_message := old.error_message;');
    expect(fn).toContain('new.processed_at := old.processed_at;');
  });

  it('fires only on a rejected -> pending move of disposition', () => {
    expect(trigger).toContain('before update of disposition on public.ingestion_staging');
    expect(trigger).toContain(
      "when (old.disposition = 'rejected' and new.disposition = 'pending')",
    );
  });

  it('is not callable by anon or authenticated', () => {
    expect(sql).toMatch(
      /revoke all on function api_private\.keep_staging_verdict_on_reopen\(\) from public, anon, authenticated;/,
    );
  });

  it('repairs only pending rows with a rejected verdict, and changes no verdict', () => {
    expect(repairAB).toContain("s.disposition = 'pending'");
    expect(repairAB).toContain("set disposition = 'rejected'");
    const setClauses = [
      ...sql.matchAll(/update public\.ingestion_staging s\s+set([\s\S]*?)\bfrom picked/g),
    ].map((m) => m[1]);
    expect(setClauses).toHaveLength(2);
    for (const set of setClauses) {
      expect(set).not.toMatch(
        /(^|,)\s*(review_status|ai_validation_status|reviewed_by|reviewed_at)\s*=/m,
      );
    }
    expect(sql).not.toMatch(/ai_validation_status\s*=\s*'(approved|pending)'/i);
    expect(sql).not.toMatch(/(update|insert into|delete from)\s+public\.venues/i);
  });

  it('skips a reopened committed row only when its venue exists', () => {
    expect(repairC).toContain('join public.venues v on v.id = s.target_record_id');
    expect(repairC).toContain("set disposition = 'skipped'");
  });

  it('records an event for every changed row', () => {
    expect(sql.match(/insert into public\.ingestion_events/g)?.length).toBe(2);
    expect(sql).toContain("'previous_error_message', u.old_error");
  });

  it('verifies the end state and the guard itself', () => {
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P2 failed/);
    expect(verify).toContain("t.tgenabled = 'O'");
    expect(verify).toMatch(
      /if v_msg is distinct from 'probe:rejected' then\s+raise exception 'P4 failed/,
    );
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});
