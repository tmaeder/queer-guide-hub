import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/20261127095153_event_programme_review_guards.sql',
  'utf8',
);
const legacy = readFileSync(
  'supabase/migrations/20261127095507_event_legacy_candidate_conflicts.sql',
  'utf8',
);

describe('reviewed event programme safeguards', () => {
  it('prevents a campground from becoming a festival umbrella', () => {
    expect(migration).toContain(
      "public.normalize_name(p.title) !~ '\\m(campsite|camping|expo)\\M|after dark|street party|pool part'",
    );
  });

  it('never counts a shared year or TBC marker as programme identity', () => {
    expect(migration).toContain("t !~ '^\\d{4}$'");
    expect(migration).toContain(
      "t <> all(array['tbc','date','dates','week','weekend','official'])",
    );
    expect(migration).toContain(
      'intersect select unnest(c.toks) except select unnest(p.city_toks)',
    );
  });

  it('applies incoming conflict checks to legacy nightly suggestions', () => {
    expect(legacy).toContain(
      'not api_private.event_identity_conflicts(api_private.event_identity_document(legacy.a_id),api_private.event_identity_document(legacy.b_id))',
    );
  });
});
