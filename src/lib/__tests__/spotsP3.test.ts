import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { isSpotsCanonical, spotPath } from '@/lib/spotsUrl';

// Strip comments so prose in a header cannot satisfy an assertion.
const read = (f: string) =>
  readFileSync(`supabase/migrations/${f}`, 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase();
const slugs = read('99991796026683_spots_p3_unique_slugs.sql');
const list = read('99991796026686_spots_p3_list.sql');
const verifyOf = (sql: string) => sql.slice(sql.indexOf('do $verify$'));

describe('spots P3 slug uniqueness', () => {
  it('guards BOTH profile tables before the write, after every other BEFORE trigger', () => {
    for (const t of ['venues', 'organizations']) {
      expect(slugs).toMatch(
        new RegExp(
          `create trigger zzzzz_spots_slug_unique\\s+before insert or update of slug, duplicate_of_id on public\\.${t}\\s+for each row execute function public\\.spots_slug_unique_guard\\(\\)`,
        ),
      );
    }
  });

  it('suffixes instead of failing, and only checks live spots', () => {
    const guard = slugs.slice(slugs.indexOf('function public.spots_slug_unique_guard()'));
    expect(guard).toContain('new.slug := v_try');
    expect(guard).toMatch(/s\.id <> new\.id and s\.duplicate_of_id is null/);
    expect(guard).toContain("then '-org'");
  });

  it('renames the ORGANISATION side and keeps its old URL as a redirect', () => {
    expect(slugs).toMatch(/where s\.kind = 'organization' and s\.duplicate_of_id is null/);
    expect(slugs).toMatch(/p\.slug = s\.slug and p\.kind = 'place' and p\.duplicate_of_id is null/);
    expect(slugs).toMatch(/insert into public\.org_slug_redirects \(old_slug, organization_id\)/);
    expect(slugs).toMatch(/update public\.organizations o\s+set slug = f\.new_slug/);
    expect(slugs).not.toMatch(/update public\.venues/);
  });

  it('lands a partial unique index on live spots only', () => {
    expect(slugs).toContain(
      'create unique index spots_slug_live_unique on public.spots (slug) where duplicate_of_id is null',
    );
  });

  it('aborts on any remaining collision or missing redirect', () => {
    const v = verifyOf(slugs);
    expect(v).toMatch(/if v_coll <> 0 then\s+raise exception/);
    expect(v).toMatch(/if v_unredirected <> 0 then\s+raise exception/);
    expect(v).toMatch(/tgenabled = 'o'\) <> 2 then\s+raise exception/);
  });

  it('takes the profile tables before spots, in a retry loop', () => {
    const lock = slugs.slice(slugs.indexOf('do $lock$'), slugs.indexOf('$lock$;'));
    expect(lock.indexOf('lock table public.venues, public.organizations')).toBeLessThan(
      lock.indexOf('lock table public.spots'),
    );
    expect(lock).toMatch(/exception when lock_not_available then\s+perform pg_sleep/);
  });
});

describe('spots P3 list_spots', () => {
  const body = list.slice(list.indexOf('function api_private.list_spots'), list.indexOf('$$;'));

  it('is a definer body behind an invoker public wrapper', () => {
    expect(body).toMatch(/stable\s+security definer/);
    expect(list).toContain('select * from api_private.list_spots(p_kind => $1');
    expect(verifyOf(list)).toMatch(/must stay an invoker wrapper/);
  });

  it('hides safety-gated rows from signed-out callers in BOTH arms', () => {
    expect(body).toContain('((select yes from signed_in) or v.safety_gated is not true)');
    expect(body).toContain('((select yes from signed_in) or o.safety_gated is not true)');
  });

  it('applies the rules of the two lists it replaces', () => {
    for (const rule of [
      'v.duplicate_of_id is null',
      'v.closed_at is null',
      "v.data_source is distinct from 'refuge-restrooms'",
      "o.status = 'active'",
      'o.duplicate_of_id is null',
      'o.primary_venue_id is null',
    ]) {
      expect(body, rule).toContain(rule);
    }
  });

  it('never reads the ungranted spots spine for the list itself', () => {
    expect(body).not.toMatch(/from public\.spots\b/);
  });

  it('caps the page size', () => {
    expect(body).toContain('least(coalesce(p_limit, 48), 100)');
  });
});

describe('spotPath (SPA half of the URL switch)', () => {
  afterEach(() => document.head.querySelector('meta[name="qg-spots-canonical"]')?.remove());

  it('keeps the old URL trees while the switch is off', () => {
    expect(isSpotsCanonical()).toBe(false);
    expect(spotPath('place', 'berghain')).toBe('/venues/berghain');
    expect(spotPath('organization', 'acme')).toBe('/organizations/acme');
  });

  it('uses /spots for both kinds once the edge says the switch is on', () => {
    const m = document.createElement('meta');
    m.name = 'qg-spots-canonical';
    m.content = '1';
    document.head.appendChild(m);
    expect(spotPath('place', 'berghain')).toBe('/spots/berghain');
    expect(spotPath('organization', 'acme')).toBe('/spots/acme');
  });
});
