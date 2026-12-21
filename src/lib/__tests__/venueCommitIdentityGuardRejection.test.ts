import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991797840245: a venue the identity guard refuses ("Matching content
 * already exists") is an expected rejection, not a stage failure. Logged as a
 * failure, three such cohorts in a row auto-paused venue_ingestion_queue
 * (2026-12-20) and venue imports stopped. Comment lines are stripped so the
 * header, which quotes the statements, cannot satisfy an assertion about them.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const sql = code(
  readFileSync(
    join(
      root,
      'supabase/migrations/99991797840245_venue_commit_identity_guard_expected_rejection.sql',
    ),
    'utf8',
  ),
);
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));
const replacement = patch.slice(patch.indexOf('v_new constant text'), patch.indexOf('begin'));
const reenable = sql.slice(
  sql.indexOf('update public.admin_automations'),
  sql.indexOf('do $verify$'),
);

describe('venue commit identity-guard rejection', () => {
  it('patches the live body by an exact-once replacement, never a restatement', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure)",
    );
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(patch).toContain('execute replace(v_def, v_old, v_new)');
    expect(sql).not.toMatch(/create or replace function public\.commit_venue_staging_batch/i);
  });

  it('classifies only the guard: its SQLSTATE and its message, together', () => {
    expect(replacement).toContain(
      "'expected_rejection', SQLSTATE = '23505' AND SQLERRM LIKE 'Matching content already exists%'",
    );
    // The error is still recorded; only its classification changes.
    expect(replacement).toContain("jsonb_build_object('error', SQLERRM,");
  });

  it('re-enables only an auto-paused venue queue', () => {
    expect(reenable).toContain("where slug = 'venue_ingestion_queue'");
    expect(reenable).toContain("last_run_status = 'auto_paused'");
    expect(reenable).toContain('enabled = false');
  });

  it('verifies the patch and that the guard still raises the classified error', () => {
    expect(verify).toContain("SQLERRM LIKE 'Matching content already exists%'");
    expect(verify).toContain('api_private.guard_content_insert()');
    expect(verify).toContain(
      "raise unique_violation using message='Matching content already exists'",
    );
    expect(verify.match(/raise exception/g)).toHaveLength(3);
  });
});
