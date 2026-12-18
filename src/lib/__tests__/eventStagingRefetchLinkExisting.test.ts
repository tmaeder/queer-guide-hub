import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218200919: festival-programme re-fetches of an already published
 * occurrence are closed as 'skipped' and linked to the event, only when they
 * carry nothing the event lacks. The event itself must never be written.
 * Comment lines are stripped so the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218200919_event_staging_refetch_link_existing.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const select = sql.slice(
  sql.indexOf('create temp table _event_refetch'),
  sql.indexOf("select set_config('app.ingestion_defer_dispatch'"),
);
const cases = sql.slice(
  sql.indexOf('with mine as materialized'),
  sql.indexOf('insert into public.ingestion_events'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('event staging re-fetch closure', () => {
  it('never writes to events', () => {
    expect(sql).not.toMatch(/(update|insert into|delete from)\s+public\.events\b/i);
  });

  it('takes only unreviewed pending duplicates of a live, public, approved event', () => {
    for (const cond of [
      "s.disposition = 'pending'",
      "s.dedup_status = 'duplicate'",
      "s.dedup_match_table = 'events'",
      's.reviewed_by is null',
      's.target_record_id is null',
      'e.duplicate_of_id is null',
      'e.is_public',
      "e.review_status = 'approved'",
    ]) {
      expect(select).toContain(cond);
    }
    expect(select).toMatch(/q\.resolved_by is not null\)/);
    expect(select).toMatch(/q\.lease_expires_at > now\(\)\)/);
  });

  it('requires the same title, the same start and a compatible end and venue', () => {
    expect(select).toContain(
      "public.dedup_despace(s.normalized_data->>'title') = public.dedup_despace(e.title)",
    );
    expect(select).toContain("(s.normalized_data->>'start_date')::timestamptz = e.start_date");
    expect(select).toContain(
      "(s.normalized_data->>'end_date')::timestamptz is not distinct from e.end_date",
    );
    expect(select).toMatch(/length\(btrim\(s\.normalized_data->>'venue_name'\)\) >= 4/);
    expect(select).toMatch(/length\(btrim\(coalesce\(e\.venue_name, ''\)\)\) >= 4/);
    expect(select).toContain("btrim(coalesce(s.normalized_data->>'venue_name', '')) = ''");
    expect(select).not.toMatch(/\b(or|and)\s+(true|false)\b|\b(true|false)\s+(or|and)\b/i);
  });

  it('links the row to its event and closes it as skipped', () => {
    expect(sql).toMatch(/set disposition = 'skipped',\s+target_record_id = r\.event_id,/);
  });

  it('checks inbox liveness only for the cases of these rows', () => {
    expect(cases).toMatch(/join _event_refetch r on c\.item->>'id' = r\.id::text/);
    expect(cases).toMatch(
      /gone as materialized \(\s+select m\.id from mine m where public\.admin_review_item/,
    );
  });

  it('verifies the end state', () => {
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P2 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P3 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P4 failed/);
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});
