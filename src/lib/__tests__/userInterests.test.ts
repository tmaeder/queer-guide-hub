import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTEREST_CATEGORIES, groupByCategory } from '@/lib/interestCategories';

const MIGRATION = '99991797221737_user_interests';
const sql = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// Comments quote the old code and the rules; assertions read statements only.
const code = sql.replace(/--[^\n]*/g, '');
const UNIFIED = '99991798139914_unified_into_picker';
const unifiedCode = readFileSync(
  join(process.cwd(), 'supabase/migrations', `${UNIFIED}.sql`),
  'utf8',
).replace(/--[^\n]*/g, '');

const seedBlock = code.slice(
  code.indexOf('with seed(slug, category, sort_order)'),
  code.indexOf('on conflict (tag_id) do nothing'),
);
const seeded = [...seedBlock.matchAll(/\('([a-z0-9-]+)','([a-z_]+)',\d+\)/g)].map((m) => ({
  slug: m[1],
  category: m[2],
}));

describe('interest vocabulary seed', () => {
  it('parses a non-trivial seed (positive control)', () => {
    expect(seeded.length).toBeGreaterThanOrEqual(30);
  });

  /**
   * THE LOAD-BEARING TEST. user_interests feeds people matching and a match is
   * shown to ANOTHER member, so an identity term here turns "people who share
   * your interests" into a way to infer someone's identity from a profile that
   * never states it. Adding one must fail the build.
   */
  const IDENTITY_TERMS = [
    'gay',
    'lesbian',
    'bisexual',
    'bi',
    'trans',
    'transgender',
    'queer',
    'nonbinary',
    'non-binary',
    'intersex',
    'asexual',
    'ace',
    'pansexual',
    'twink',
    'bear',
    'femme',
    'butch',
    'poz',
    'hiv',
    'kink',
    'cruisy',
    'cruising',
    'leather',
    'fetish',
    'chemsex',
  ];

  it('contains no identity, kink or sexual-health terms', () => {
    const offenders = seeded
      .map((s) => s.slug)
      .filter((s) =>
        IDENTITY_TERMS.some((t) => s === t || s.startsWith(`${t}-`) || s.endsWith(`-${t}`)),
      );
    expect(offenders).toEqual([]);
  });

  it('only uses categories the frontend knows, and the CHECK agrees', () => {
    for (const s of seeded) expect(INTEREST_CATEGORIES).toContain(s.category);
    // The latest CHECK (99991798139914 added the private `scene` group).
    const check = unifiedCode.slice(
      unifiedCode.indexOf('add constraint interest_terms_category_check'),
    );
    for (const c of INTEREST_CATEGORIES) expect(check.slice(0, 300)).toContain(`'${c}'`);
  });

  it('has no duplicate slugs', () => {
    const slugs = seeded.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('filters the seed to active, non-sensitive, non-adult tags', () => {
    expect(seedBlock).toMatch(/t\.status = 'active'/);
    expect(seedBlock).toMatch(/coalesce\(t\.is_sensitive, false\) = false/);
    expect(seedBlock).toMatch(/coalesce\(t\.is_adult, false\) = false/);
    expect(seedBlock).toContain("'Sexual Orientation'");
    expect(seedBlock).toContain("'Gender Identity'");
  });
});

describe('user_interests store', () => {
  it('is owner-only under RLS and not readable by anon', () => {
    expect(code).toMatch(/alter table public\.user_interests enable row level security/);
    expect(code).toMatch(
      /user_interests_own_select[\s\S]*?using \(user_id = \(select auth\.uid\(\)\)\)/,
    );
    expect(code).toMatch(/revoke all on public\.user_interests from anon, authenticated/);
    expect(code).not.toMatch(/grant [a-z, ]*on public\.user_interests to [a-z, ]*anon/);
  });

  it('enforces the 12-pick limit in the database', () => {
    expect(code).toMatch(/>= 12 then\s+raise exception/);
  });

  it('shows other members interests only when get_public_profile_safe would', () => {
    const fn = code.slice(
      code.indexOf('create or replace function api_private.get_member_interests'),
    );
    expect(fn).toMatch(/api_private\.get_public_profile_safe\(p_user_id\) \? 'interests'/);
    expect(fn.indexOf("? 'interests'")).toBeLessThan(fn.indexOf('return query'));
  });
  it('compares picks for person cards only behind the same visibility gate', () => {
    const fn = code.slice(
      code.indexOf('create or replace function api_private.shared_interests_with'),
    );
    const body = fn.slice(0, fn.indexOf('$fn$;'));
    expect(body).toMatch(/api_private\.get_public_profile_safe\(c\.id\) \? 'interests'/);
    expect(body).toContain('p_user_ids[1:100]');
    expect(body).toMatch(/c\.id <> v_viewer/);
    expect(code).toMatch(
      /revoke all on function public\.shared_interests_with\(uuid\[\]\) from public, anon/,
    );
  });
});

describe('matching', () => {
  const patch = code.slice(code.indexOf('api_private.compute_compatibility(uuid,uuid)'));

  it('replaces the vibe overlap with weighted user_interests overlap', () => {
    expect(patch).toContain('from public.user_interests a');
    expect(patch).toMatch(/2 \+ 2 \* \(1 - it\.member_count/);
    expect(patch).toContain('least(round(coalesce(v_interest_pts,0)), 12)');
  });

  it('refuses to patch when an anchor is missing instead of skipping silently', () => {
    expect(patch).toMatch(/if n1 <> 1 or n2 <> 1 or n3 <> 1 then\s+raise exception/);
  });

  it('dating rank_pair also reads user_interests', () => {
    expect(code).toMatch(/dating_private\.rank_pair\(uuid,uuid\)/);
    expect(code).toMatch(/if na <> 1 or nb <> 1 then\s+raise exception/);
  });
});

describe('groupByCategory', () => {
  it('keeps display order and drops empty groups', () => {
    const groups = groupByCategory([
      { category: 'active' as const, id: 1 },
      { category: 'going_out' as const, id: 2 },
    ]);
    expect(groups.map((g) => g.category)).toEqual(['going_out', 'active']);
  });
});

/**
 * One list (99991798139914): the old place "vibes" became the private `scene`
 * group. A private pick must never reach another member, so every
 * people-facing reader is patched to drop it. Removing any patch must fail.
 */
describe('private scene picks', () => {
  it('seeds the scene group as private', () => {
    expect(unifiedCode).toMatch(/select t\.id, 'scene', s\.ord, true/);
    expect(unifiedCode).toContain("('cruising',1)");
  });

  it('patches every people-facing reader to drop private picks', () => {
    for (const fn of [
      'api_private.get_member_interests(uuid)',
      'api_private.shared_interests_with(uuid[])',
      'api_private.compute_compatibility(uuid,uuid)',
      'api_private.similar_members(integer)',
      'dating_private.rank_pair(uuid,uuid)',
      'api_private.get_public_profile_safe(uuid)',
    ]) {
      expect(unifiedCode).toContain(`array['${fn}',`);
    }
    expect(unifiedCode).toMatch(/if v_n <> 1 then\s+raise exception/);
  });

  it('keeps private picks out of the 12-pick limit', () => {
    expect(unifiedCode).toMatch(/if not v_private and \(/);
  });

  it('takes profiles.interests away from members (it holds private picks)', () => {
    expect(unifiedCode).toContain(
      'revoke select (interests), insert (interests), update (interests) on public.profiles from authenticated',
    );
    expect(unifiedCode).toMatch(/create trigger user_interests_mirror\s+after insert or delete/);
  });

  it('grants the new column to the roles that read the vocabulary', () => {
    // interest_terms has COLUMN grants and interest_vocabulary() is INVOKER:
    // without this the picker read 42501 and rendered nothing on prod.
    expect(unifiedCode).toContain(
      'grant select (is_private) on public.interest_terms to anon, authenticated',
    );
  });
});

/**
 * Directory "members into X" (99991798143643): must match shared picks only,
 * respect the interests visibility gate and blocks, and stay closed to anon.
 */
describe('member_ids_by_interests', () => {
  const dir = readFileSync(
    join(process.cwd(), 'supabase/migrations', '99991798143643_member_ids_by_interests.sql'),
    'utf8',
  ).replace(/--[^\n]*/g, '');

  it('matches shared picks only, behind the visibility gate and blocks', () => {
    expect(dir).toContain('and it.is_active and not it.is_private');
    expect(dir).toMatch(/api_private\.get_public_profile_safe\(c\.user_id\) \? 'interests'/);
    expect(dir).toMatch(/not public\.intimate_is_blocked\(/);
    expect(dir).toMatch(/\(select auth\.uid\(\)\) is not null/);
  });

  it('is not callable by anon', () => {
    expect(dir).toMatch(
      /revoke all on function public\.member_ids_by_interests\(uuid\[\]\) from public, anon/,
    );
    expect(dir).not.toMatch(/grant execute[^;]*member_ids_by_interests[^;]*anon/);
  });
});
