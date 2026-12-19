import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218211135 (standing organisation commit step) and 20261218210821
 * (unverified Europlus organisations rejected, owner decision). Comment lines
 * are stripped so a header cannot satisfy an assertion.
 */
const read = (file: string) =>
  readFileSync(join(__dirname, '../../..', 'supabase/migrations', file), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');

const commit = read('20261218211135_organization_staging_commit.sql');
const item = commit.slice(
  commit.indexOf('create or replace function api_private.commit_organization_staging_item'),
  commit.indexOf('create or replace function api_private.commit_organization_staging_batch'),
);
const batch = commit.slice(
  commit.indexOf('create or replace function api_private.commit_organization_staging_batch'),
  commit.indexOf('revoke all on function'),
);
const verify = commit.slice(commit.indexOf('do $verify$'));
const reject = read('20261218210821_europlus_organizations_rejected.sql');

describe('organisation commit step', () => {
  it('commits only approved pending organisation rows', () => {
    expect(item).toContain("s.target_table <> 'organizations' or s.disposition <> 'pending'");
    expect(item).toContain(
      "s.ai_validation_status <> 'approved' or s.review_status not in ('auto', 'approved')",
    );
    expect(batch).toContain(
      "coalesce(s.source_name, s.source_type, '') not in ('gayout', 'outxout')",
    );
  });

  it('holds instead of guessing', () => {
    for (const reason of [
      'organisation name is empty',
      'country could not be resolved',
      'the source marks this organisation inactive',
      'the linked organisation no longer exists',
      'several organisations share this website',
      'an organisation with this name exists in this country, not provably in the same city',
      'several organisations with this name exist in this country',
      'the matching organisation is in another country',
    ]) {
      expect(item).toContain(reason);
    }
    expect(item).toMatch(
      /if v_hits > 1 then\s+v_reason := 'several organisations share this website/,
    );
    expect(item).toMatch(
      /if v_hits = 1 and \(v_city is null or \(select o\.city_id from public\.organizations o where o\.id = v_target\) is distinct from v_city\) then/,
    );
    expect(item).toMatch(
      /set review_status = 'pending_review', error_message = 'E_ORG_COMMIT_HOLD: '/,
    );
  });

  it('never uses a social link as the website', () => {
    expect(item).toMatch(
      /if k is null then\s+if v_web is null then v_web := u; end if;\s+elsif k <> 'other' and not v_social \? k then/,
    );
    expect(item.match(/v_web :=/g)?.length).toBe(1);
  });

  it('creates through org_mint and merges by gap-fill only', () => {
    expect(item).toContain('public.org_mint(v_name, v_web, v_city, v_country');
    expect(item).toContain("public.merge_gap_patch('organization', to_jsonb(v_old), v_donor)");
    expect(item).not.toMatch(/insert into public\.organizations/i);
  });

  it('never changes a row verdict except to send it to Review', () => {
    expect(commit).not.toMatch(
      /(\bset\s+|,\s*)(ai_validation_status|review_status)\s*=\s*'(?!pending_review')/i,
    );
    expect(commit.match(/(\bset\s+|,\s*)review_status\s*=\s*'pending_review'/gi)?.length).toBe(2);
  });

  it('is scheduled, registered and not callable by anon or authenticated', () => {
    expect(commit).toMatch(/cron\.schedule\('organization_staging_commit', '7-59\/15 \* \* \* \*'/);
    expect(commit).toMatch(
      /revoke all on function api_private\.commit_organization_staging_batch\(integer\) from public, anon, authenticated;/,
    );
    expect(commit).toMatch(
      /revoke all on function api_private\.commit_organization_staging_item\(uuid, text\) from public, anon, authenticated;/,
    );
  });

  it('verifies, including that no row failed inside the commit', () => {
    for (const p of ['P1', 'P2', 'P6']) {
      expect(verify).toMatch(new RegExp(`if v_bad <> 0 then\\s+raise exception '${p} failed`));
    }
    expect(verify).toContain("e.payload ? 'error' and e.created_at >= now()");
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});

describe('Europlus organisations rejected', () => {
  it('rejects only unreviewed Europlus organisation rows in Review', () => {
    for (const cond of [
      "s.source_name = 'europlus-fetish-calendar'",
      "s.target_table = 'organizations'",
      "s.disposition = 'pending'",
      "s.review_status = 'pending_review'",
      's.reviewed_by is null',
    ]) {
      expect(reject).toContain(cond);
    }
    expect(reject).toMatch(/review_status = 'rejected',\s+disposition = 'rejected',/);
    expect(reject).not.toMatch(/(insert into|update|delete from)\s+public\.organizations\b/i);
  });
});
