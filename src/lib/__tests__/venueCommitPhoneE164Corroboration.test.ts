import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991798223974: the venue commit handed a digits-only national phone
 * ("03076770787") to staged_venue_match_corroborated as "phone_e164". The
 * matched venue holds "+493076770787", so the helper read a contradiction,
 * the merge branch was skipped and the approved duplicate was rejected by the
 * identity guard. Comment lines are stripped so the header cannot satisfy an
 * assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../../supabase/migrations/99991798223974_venue_commit_phone_e164_corroboration.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));
const recommit = sql.slice(sql.indexOf('do $recommit$'), sql.indexOf('end $recommit$'));

describe('venue commit passes an E.164 phone to corroboration', () => {
  it('sets v_phone_n from canonicalize_phone using the resolved country', () => {
    expect(patch).toContain(
      "v_phone_n := public.canonicalize_phone(v_phone, v_country_code)->>'e164';",
    );
    expect(patch).toContain('execute replace(v_def, v_old, v_new)');
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
  });

  it('asserts the assignment sits after the country lookup and before every identity use', () => {
    expect(verify).toContain("INTO v_country_id, v_country_code");
    expect(verify).toContain('api_private.lock_content_identity');
    expect(verify).toContain('api_private.staged_venue_match_corroborated');
    expect(verify).toMatch(/if v_at = 0 then\s+raise exception/);
    expect(verify).toMatch(/v_at > position\(.api_private.staged_venue_match_corroborated. in v_code\) then\s+raise exception/);
  });

  it('re-commits only approved duplicates rejected by the identity guard, one savepoint each', () => {
    expect(recommit).toContain("s.disposition = 'rejected'");
    expect(recommit).toContain("s.review_status in ('approved', 'auto')");
    expect(recommit).toContain("ilike '%Matching content already exists%'");
    expect(recommit).toContain("s.dedup_status in ('duplicate', 'merge_candidate')");
    expect(recommit).toMatch(/exception when others then\s+v_failed := v_failed \+ 1;/);
  });
});
