import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 99991796152862: personality-source-verify attaches evidence as PENDING claims
 * and an admin approval verifies them. The claim guard refuses verified claims
 * from service_role on purpose; these assertions pin that the machine never
 * writes `verified`, never loosens the guard, and that approval is the only
 * promotion path.
 */
const FILE = '99991796152862_personality_source_verify.sql';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', FILE), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/--.*$/, ''))
  .join('\n');

const applyFn = sql.slice(
  sql.indexOf('create or replace function public.personality_source_verify_apply'),
  sql.indexOf('revoke all on function public.personality_source_verify_apply'),
);
const patch = sql.slice(sql.indexOf("v_anchor text := E'  update public.personalities"));

describe('personality source verification migration', () => {
  it('writes machine claims as pending, never verified', () => {
    expect(applyFn).toMatch(/v_src\.id, v_conf, 'pending', now\(\)/);
    expect(applyFn).not.toMatch(/'verified'/);
    expect(applyFn).toContain("c_marker constant text := 'machine:personality-source-verify'");
  });

  it('only overwrites an existing claim the machine itself left pending', () => {
    expect(applyFn).toMatch(
      /where public\.personality_claim_sources\.verification_status = 'pending'\s+and \(public\.personality_claim_sources\.reviewed_by is null\s+or public\.personality_claim_sources\.reviewed_by = c_marker\)/,
    );
  });

  it('refuses to overwrite a field that already meets the publication rules', () => {
    expect(applyFn).toContain('already valid, not overwriting');
    expect(applyFn).toMatch(/raise exception 'personality_source_verify_apply: % already valid/);
  });

  it('refuses a claim whose value is not the current field value', () => {
    expect(applyFn).toMatch(
      /if v_claim->>'value' is distinct from \(to_jsonb\(r\)->>v_field\) then\s+raise exception/,
    );
  });

  it('does not touch the claim guard', () => {
    expect(sql).not.toMatch(/personality_editorial_claim_guard/);
    expect(sql).not.toMatch(/request\.jwt\.claims/);
  });

  it('promotes on approval under the approving admin, before publishing, by anchor with a count check', () => {
    expect(patch).toMatch(/if v_hits <> 1 then\s+raise exception/);
    expect(patch).toContain(
      "set verification_status = ''verified'', reviewed_by = auth.uid()::text",
    );
    expect(patch).toContain("c.reviewed_by = ''machine:personality-source-verify''");
    expect(patch).toContain('c.verified_value is not distinct from (to_jsonb(r) ->> c.field_name)');
    expect(patch).toMatch(/\|\| v_anchor\);/);
  });

  it('keeps both functions service_role only', () => {
    for (const fn of [
      'personality_source_verify_candidates(integer)',
      'personality_source_verify_apply(uuid, jsonb)',
    ]) {
      expect(sql).toContain(
        `revoke all on function public.${fn} from public, anon, authenticated;`,
      );
      expect(sql).toContain(`grant execute on function public.${fn} to service_role;`);
    }
  });

  it('does not drop never-visited people from the work list (NOT NULL is NULL)', () => {
    expect(sql).toMatch(
      /and not coalesce\(\s+p\.enrichment_status->'personality_source_verify'->>'fingerprint'/,
    );
  });
});
