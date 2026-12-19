import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218205957: approved GayOut organisation rows stranded by failed
 * weekly runs are committed through the canonical commit_gayout_staging_batch,
 * with each row's duplicate question settled from evidence first. Comment lines
 * are stripped so the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261218205957_gayout_organization_stall_commit.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const select = sql.slice(
  sql.indexOf('create temp table _gayout_orgs'),
  sql.indexOf("select set_config('app.ingestion_defer_dispatch'"),
);
const klass = select.slice(select.indexOf('select s.*,'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('GayOut organisation stall commit', () => {
  it('takes only approved, unreviewed GayOut organisation rows', () => {
    for (const cond of [
      "s.source_name = 'gayout'",
      "s.target_table = 'organizations'",
      "s.disposition = 'pending'",
      "s.ai_validation_status = 'approved'",
      "s.review_status in ('auto', 'approved')",
      's.reviewed_by is null',
    ]) {
      expect(select).toContain(cond);
    }
  });

  it('merges only on the same name plus a matching domain or city', () => {
    expect(klass).toMatch(
      /public\.dedup_despace\(s\.n->>'name'\) = public\.dedup_despace\(s\.oname\)\s+and \(\(s\.sdom is not null and s\.sdom = s\.odom\)/,
    );
    expect(klass).toMatch(/when s\.oid is null and s\.dom_hits = 1 then 'merge'/);
  });

  it('creates new only when nothing contradicts it, and holds everything else', () => {
    expect(klass).toMatch(/s\.sdom <> s\.odom\s+and s\.ocity is not null/);
    expect(klass).toMatch(
      /when s\.oid is null and s\.dom_hits = 0 and s\.name_hits = 0 then 'new'/,
    );
    expect(klass).toMatch(/else 'hold'/);
  });

  it('commits through the canonical GayOut commit and closes the helper run as cancelled', () => {
    expect(sql).toMatch(/public\.commit_gayout_staging_batch\(v_run, 'organizations', 10\)/);
    expect(sql).toMatch(/set status = 'cancelled', completed_at = now\(\)/);
    expect(sql).not.toMatch(/status\s*=\s*'completed'/);
    expect(sql).not.toMatch(/(insert into|update|delete from)\s+public\.organizations\b/i);
  });

  it('sends held rows to Review instead of committing them', () => {
    expect(sql).toMatch(
      /set review_status = 'pending_review',[\s\S]*?where s\.id = g\.id and g\.klass = 'hold'/,
    );
  });

  it('verifies the outcome', () => {
    for (const p of ['P1', 'P2', 'P3', 'P4']) {
      expect(verify).toMatch(new RegExp(`if v_bad <> 0 then\\s+raise exception '${p} failed`));
    }
    expect(verify).toMatch(/where p\.status <> 'cancelled'\) then\s+raise exception 'P5 failed/);
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});
