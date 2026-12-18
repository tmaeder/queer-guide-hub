import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase/migrations');
const MIGRATION = '99991797581410_venue_dedup_same_site_single_token.sql';
const sql = readFileSync(join(DIR, MIGRATION), 'utf8');
const code = sql.replace(/^\s*--.*$/gm, '');

/** Latest migration that (re)defines venue_pair_auto_eligible, excluding this one. */
function latestEligibleBody(): string {
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql') && f !== MIGRATION)
    .sort();
  for (const f of files.reverse()) {
    const src = readFileSync(join(DIR, f), 'utf8');
    const m = src.match(
      /function api_private\.venue_pair_auto_eligible\(keep_id uuid,drop_id uuid,reason text\)[\s\S]*?\$\$([\s\S]*?)\$\$;/,
    );
    if (m) return m[1];
  }
  throw new Error('no definition of venue_pair_auto_eligible found');
}

const count = (hay: string, needle: string) => hay.split(needle).length - 1;

describe('venue dedup: one-word names merge only when the site agrees', () => {
  const body = latestEligibleBody();
  const nameAnchor = `if public.dedup_despace(a->>'name')<>public.dedup_despace(b->>'name') and not (`;
  const retAnchor = `return api_private.same_venue_premises(a,b) or`;

  it('patches anchors that occur exactly once in the current definition', () => {
    expect(count(body, nameAnchor)).toBe(1);
    expect(count(body, retAnchor)).toBe(1);
    expect(code).toContain(nameAnchor);
    expect(code).toContain(retAnchor);
  });

  it('requires every site signal, not any one of them', () => {
    const fn = code.slice(
      code.indexOf('function api_private.venue_same_site_corroborated'),
      code.indexOf('revoke all on function api_private.venue_same_site_corroborated'),
    );
    for (const part of [
      'cardinality(public.dedup_core_tokens(a.name, a.city)) >= 1',
      '= public.dedup_core_tokens(b.name, b.city)',
      'a.category = b.category',
      'a.website_domain = b.website_domain',
      'public.dedup_house_number(a.address) = public.dedup_house_number(b.address)',
    ]) {
      expect(fn).toContain(part);
    }
    expect(fn).toMatch(/< 50(?!\d)/);
    expect(fn).not.toMatch(/\bor\b/i);
    expect(fn).toContain('coalesce(');
  });

  it('is not callable by anon or members', () => {
    expect(code).toMatch(
      /revoke all on function api_private\.venue_same_site_corroborated\(uuid, uuid\) from public, anon, authenticated/,
    );
    expect(code).not.toMatch(
      /grant execute on function api_private\.venue_same_site_corroborated[^;]*(anon|authenticated)/,
    );
  });

  it('merges the Belfast pair through the reversible core, keeping the older row', () => {
    expect(code).toMatch(
      /v_keep constant uuid := 'c690c557-b6b7-4095-b0fb-5e21366b83ad'[\s\S]*v_drop constant uuid := '988587a3-d911-4820-b8bc-053af291c0a0'[\s\S]*perform public\._venue_merge_core\(v_keep, v_drop, null\)/,
    );
  });

  it('postconditions raise', () => {
    const verify = code.slice(code.indexOf('do $verify$'));
    expect(count(verify, 'raise exception')).toBe(4);
  });
});
