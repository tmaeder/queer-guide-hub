import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218202244 (owner decision 2026-12-18): past Europlus nights are
 * rejected, the 2027 ones stay in Review, and no event is written. Comment
 * lines are stripped so the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218202244_europlus_past_nights_rejected.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const select = sql.slice(
  sql.indexOf('create temp table _europlus_past'),
  sql.indexOf("select set_config('app.ingestion_defer_dispatch'"),
);
const update = sql.slice(
  sql.indexOf('update public.ingestion_staging s'),
  sql.indexOf('update public.review_queue q'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('Europlus past nights', () => {
  it('selects only open, unreviewed Europlus event rows dated before 2026-12-18', () => {
    for (const cond of [
      "s.source_name = 'europlus-fetish-calendar'",
      "s.target_table = 'events'",
      "s.disposition = 'pending'",
      's.reviewed_by is null',
      "(s.normalized_data#>>'{dates,start}')::date < date '2026-12-18'",
    ]) {
      expect(select).toContain(cond);
    }
    expect(select).not.toMatch(/<=\s*date '2026-12-18'|current_date|now\(\)::date/);
  });

  it('rejects in both columns and records the decision', () => {
    expect(update).toMatch(/review_status = 'rejected',\s+disposition = 'rejected',/);
    expect(update).toContain('Owner decision 2026-12-18');
  });

  it('never writes to events or venues', () => {
    expect(sql).not.toMatch(/(update|insert into|delete from)\s+public\.(events|venues)\b/i);
  });

  it('checks inbox liveness only for these rows', () => {
    expect(sql).toMatch(
      /gone as materialized \(\s+select m\.id from mine m where public\.admin_review_item/,
    );
  });

  it('verifies that past rows are closed and future rows untouched', () => {
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P2 failed/);
    expect(verify).toMatch(
      />= date '2026-12-18';\s+if v_bad <> 0 then\s+raise exception 'P3 failed/,
    );
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P4 failed/);
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});
