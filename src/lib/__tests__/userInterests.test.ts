import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTEREST_CATEGORIES, groupByCategory } from '@/lib/interestCategories';

const MIGRATION = '99991797221737_user_interests';
const sql = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// Comments quote the old code and the rules; assertions read statements only.
const code = sql.replace(/--[^\n]*/g, '');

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
    for (const c of INTEREST_CATEGORIES) expect(code).toContain(`'${c}'`);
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
