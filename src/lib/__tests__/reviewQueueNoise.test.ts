import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = (name: string) =>
  readFileSync(`supabase/migrations/${name}.sql`, 'utf8').replace(/^\s*--.*$/gm, '');

describe('city dedup candidates', () => {
  const f = sql('999917980035326_city_dedup_candidates_bbox');
  it('bounds the cross-country arm with the indexed point expression before haversine', () => {
    const arm = f.slice(f.indexOf("'name_geo_proximity'"));
    expect(arm).toMatch(
      /st_makepoint\(c\.longitude::float8, c\.latitude::float8\)\s*&& st_makeenvelope/,
    );
    expect(arm.indexOf('st_makeenvelope')).toBeLessThan(arm.indexOf('< 25000'));
  });
});

describe('GeoNames re-gate', () => {
  const f = sql('999917980035327_geonames_city_staging_regate');
  it('only touches undecided, validator-approved GeoNames city rows', () => {
    for (const c of [
      "source_type = 'geonames'",
      "target_table = 'cities'",
      "ai_validation_status = 'approved'",
      'reviewed_by is null',
    ])
      expect(f).toContain(c);
    expect(f).toMatch(/place_score >= 40/);
  });
});

describe('default deny: tags on past events', () => {
  const f = sql('999917980035328_review_default_deny_past_event_tags');
  it('rejects only entity-tag-rules proposals on completed or merged events', () => {
    const block = f.slice(f.indexOf('with d as ('), f.indexOf('returning t.id'));
    expect(block).toContain("t.source='entity-tag-rules-v1'");
    expect(block).toContain("t.entity_type='event'");
    expect(block).toContain("(e.status='completed' or e.duplicate_of_id is not null)");
    expect(f).toMatch(/if not p_dry_run then\s*with d as/);
  });
});

describe('event artwork single owner', () => {
  const f = sql('999917980035329_accept_event_venue_artwork');
  const fn = f.slice(f.indexOf('create function'), f.indexOf('$$;'));
  it('requires two dates, then one publisher, or one venue or title in one city', () => {
    expect(fn).toContain('count(distinct (k.start_date at time zone');
    expect(fn).toMatch(/count\(distinct k\.data_source\) = 1/);
    expect(fn).toMatch(/count\(distinct k\.ckey\) = 1/);
    expect(fn).toMatch(/count\(distinct k\.vkey\) = 1/);
    expect(fn).toMatch(/count\(distinct public\.dedup_despace\(k\.title\)\) = 1/);
  });
  it('compares venue and city by name, not by id', () => {
    expect(fn).toContain('public.dedup_despace(coalesce(v.name, e.venue_name))');
    expect(fn).toContain('lower(btrim(coalesce(c.name, e.city)))');
  });
  it('gates both detectors and never auto-accepts on a safety-gated event', () => {
    expect(f).toContain('and not api_private.event_artwork_has_single_owner(u)');
    expect(f).toContain('or api_private.event_artwork_has_single_owner(p_image_url)');
    expect(f).toContain('not coalesce(e.safety_gated, false)');
  });
});
