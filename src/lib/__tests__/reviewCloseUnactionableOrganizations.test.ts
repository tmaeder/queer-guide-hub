/**
 * Guard for 99991798011072: run_review_queue_close_unactionable() must treat
 * organizations as real entities. Without the arm every organization proposal
 * read as entity_missing and was auto-rejected within five minutes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991798011072_review_close_unactionable_organizations.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));

describe('close-unactionable covers organizations', () => {
  it('adds the organization arm and existence check to the live body, exactly once', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.run_review_queue_close_unactionable(integer)'::regprocedure)",
    );
    expect(patch).toContain("WHEN ''organization'' THEN (");
    expect(patch).toContain('WHEN o.duplicate_of_id IS NOT NULL');
    expect(patch).toContain("WHEN o.status IS DISTINCT FROM ''active''");
    expect(patch).toContain(
      "UNION ALL SELECT 1 FROM public.organizations o WHERE q.entity_type=''organization'' AND o.id=q.entity_id))",
    );
    expect(patch.match(/does not occur exactly once/g)).toHaveLength(2);
    expect(patch).not.toMatch(/create or replace function/i);
  });

  it('reopens only machine-closed entity_missing rows of active organizations', () => {
    const reopen = sql.slice(
      sql.indexOf('update public.entity_review_queue'),
      sql.indexOf('do $verify$'),
    );
    expect(reopen).toContain("q.entity_type = 'organization'");
    expect(reopen).toContain('q.reviewer_id is null');
    expect(reopen).toContain("q.reviewer_note like 'auto-unactionable: entity_missing%'");
    expect(reopen).toContain("o.status = 'active'");
  });
});
