import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218132012: an undated or untitled event that commit rejects is
 * an expected rejection, not a stage failure. Logged as a failure, three such
 * cohorts in a row auto-paused event_ingestion_queue (2026-12-16) and event
 * publishing stopped. Comment lines are stripped so the header, which quotes
 * the statements, cannot satisfy an assertion about them.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const sql = code(
  readFileSync(
    join(root, 'supabase/migrations/20261218132012_event_commit_deterministic_rejections.sql'),
    'utf8',
  ),
);
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));
const replacement = patch.slice(patch.indexOf('v_new constant text'), patch.indexOf('begin'));

describe('event commit deterministic rejections', () => {
  it('patches the live body by an exact-once replacement, never a restatement', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure)",
    );
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(patch).toContain('execute replace(v_def, v_old, v_new)');
    expect(sql).not.toMatch(/create or replace function public\.commit_event_staging_batch/i);
  });

  it('keeps the existing class and adds missing start date and title', () => {
    expect(replacement).toContain(
      "SQLSTATE='23514' AND SQLERRM LIKE 'event_city_resolution_refused:%'",
    );
    expect(replacement).toContain("SQLERRM LIKE 'event_missing_start_date:%'");
    expect(replacement).toContain("SQLERRM LIKE 'event_missing_title:%'");
  });

  it('scopes the new classes to the default RAISE SQLSTATE, not to every error', () => {
    expect(replacement).toMatch(
      /SQLSTATE='P0001' AND \(SQLERRM LIKE 'event_missing_start_date:%' OR SQLERRM LIKE 'event_missing_title:%'\)/,
    );
    // A bare OR on the message alone would also classify unrelated errors
    // whose text happens to start the same way.
    expect(replacement).not.toMatch(/OR SQLERRM LIKE 'event_missing_start_date:%'\)?;/);
  });

  it('verifies the result after applying, and raises when it is missing', () => {
    expect(verify).toMatch(/event_missing_start_date:%[\s\S]*raise exception/);
    expect(verify).toContain("RAISE EXCEPTION 'event_missing_start_date: staging=%'");
    expect(verify.match(/raise exception/g)).toHaveLength(2);
  });
});
