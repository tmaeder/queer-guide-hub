import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = (name: string) =>
  readFileSync(`supabase/migrations/${name}.sql`, 'utf8').replace(/^\s*--.*$/gm, '');

describe('city dedup candidates', () => {
  const f = sql('99991798032836_city_dedup_candidates_bbox');
  it('bounds the cross-country arm with the indexed point expression before haversine', () => {
    const arm = f.slice(f.indexOf("'name_geo_proximity'"));
    expect(arm).toMatch(
      /st_makepoint\(c\.longitude::float8, c\.latitude::float8\)\s*&& st_makeenvelope/,
    );
    expect(arm.indexOf('st_makeenvelope')).toBeLessThan(arm.indexOf('< 25000'));
  });
});

describe('GeoNames re-gate', () => {
  const f = sql('99991798033020_geonames_city_staging_regate');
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
  const f = sql('99991798033160_review_default_deny_past_event_tags');
  it('rejects only entity-tag-rules proposals on completed or merged events', () => {
    const block = f.slice(f.indexOf('with d as ('), f.indexOf('returning t.id'));
    expect(block).toContain("t.source='entity-tag-rules-v1'");
    expect(block).toContain("t.entity_type='event'");
    expect(block).toContain("(e.status='completed' or e.duplicate_of_id is not null)");
    expect(f).toMatch(/if not p_dry_run then\s*with d as/);
  });
});

describe('event artwork single place', () => {
  const f = sql('99991798033496_accept_event_venue_artwork');
  it('requires two dates and one city, then one venue or one title', () => {
    const fn = f.slice(f.indexOf('create function'), f.indexOf('$$;'));
    expect(fn).toContain('count(distinct (e.start_date at time zone');
    expect(fn).toMatch(
      /count\(distinct coalesce\(e\.city_id::text, lower\(btrim\(e\.city\)\)\)\) = 1/,
    );
    expect(fn).toMatch(/dedup_despace\(e\.venue_name\)\)\) = 1/);
    expect(fn).toMatch(/dedup_despace\(e\.title\)\) = 1/);
  });
  it('never auto-accepts on a safety-gated event', () => {
    expect(f).toContain('not coalesce(e.safety_gated, false)');
  });
});
