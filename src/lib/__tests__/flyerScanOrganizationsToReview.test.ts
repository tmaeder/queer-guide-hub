import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218214817 (owner decision 2026-12-18): flyer-scan organisation
 * rows that never reached review are sent to the inbox, with a note on what to
 * check. Nothing is published or rejected. Comment lines are stripped so the
 * header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218214817_flyer_scan_organizations_to_review.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const select = sql.slice(
  sql.indexOf('create temp table _flyer_orgs'),
  sql.indexOf('update public.ingestion_staging s'),
);
const update = sql.slice(
  sql.indexOf('update public.ingestion_staging s'),
  sql.indexOf('insert into public.ingestion_events'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('flyer-scan organisations to review', () => {
  it('selects only stalled, unreviewed flyer-scan organisation rows', () => {
    for (const cond of [
      "s.target_table = 'organizations'",
      "s.source_type = 'community-flyer'",
      "s.disposition = 'pending'",
      "s.review_status = 'auto'",
      "s.ai_validation_status = 'pending'",
      's.reviewed_by is null',
    ]) {
      expect(select).toContain(cond);
    }
  });

  it('moves them to Review and decides nothing', () => {
    expect(update).toMatch(
      /set review_status = 'pending_review',\s+ai_validation_status = 'needs_review',/,
    );
    expect(update).not.toMatch(/disposition|'approved'|'rejected'/);
    expect(sql).not.toMatch(/(insert into|update|delete from)\s+public\.organizations\b/i);
  });

  it('tells the reviewer what to check', () => {
    expect(select).toContain('probably a person, not an organisation');
    expect(select).toContain('its only website is a social-media page');
    expect(select).toContain('no country in the scan');
  });

  it('verifies that the inbox lists them', () => {
    expect(verify).toMatch(
      /not exists \(select 1 from public\.triage_src_staging t where t\.id = f\.id\);\s+if v_bad <> 0 then\s+raise exception 'P2 failed/,
    );
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'P3 failed/);
  });
});
