import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MILESTONE_CATEGORIES } from '@/types/milestone';

const migration = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/99991790059807_milestone_data_quality_programme.sql'),
  'utf8',
);

describe('milestone data-quality programme', () => {
  it('exposes the expanded controlled category vocabulary', () => {
    expect(MILESTONE_CATEGORIES).toEqual(
      expect.arrayContaining([
        'culture-media',
        'politics-representation',
        'health-aids',
        'community-institution',
      ]),
    );
  });

  it('does not reward day precision or require optional tags', () => {
    const calculator = migration.slice(
      migration.indexOf('create or replace function public.compute_milestone_quality_dimensions'),
      migration.indexOf('create or replace function public.compute_milestone_completeness'),
    );
    expect(calculator).not.toContain("date_precision = 'day'");
    expect(calculator).not.toContain('cardinality(tags)');
    expect(calculator).toContain("'precision',date_precision");
  });

  it('keeps blocked and rate-limited sources distinct from missing sources', () => {
    expect(migration).toContain("'blocked','rate_limited','missing'");
    expect(migration).toContain("h.health_state='missing'");
    expect(migration).toContain("h.health_state in ('unknown','blocked','rate_limited','error')");
  });

  it('gates publication and removes stale merged coverage rows', () => {
    expect(migration).toContain('milestone_publication_quality_guard');
    expect(migration).toContain('Tier A/B milestones require a reviewed category');
    expect(migration).toContain('m.duplicate_of_id is null');
    expect(migration).toContain('delete from public.milestone_coverage_gaps');
  });

  it('requires Tier A media while tracking Tier B against a portfolio target', () => {
    expect(migration).toContain("case when quality_tier='A'");
    expect(migration).toContain("'tier_b_imagery'");
    expect(migration).toContain('milestones_due_for_quality_image');
  });
});
