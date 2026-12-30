import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const migration = readFileSync(
  join(root, 'supabase/migrations/20260924043359_country_data_quality_programme.sql'),
  'utf8',
);
const readinessMigration = readFileSync(
  join(root, 'supabase/migrations/20260925112543_country_review_readiness_health.sql'),
  'utf8',
);
const translationWorker = readFileSync(
  join(root, 'supabase/functions/translate-i18n-batch/index.ts'),
  'utf8',
);
const editorialWorker = readFileSync(
  join(root, 'supabase/functions/pipeline-enrich-country-editorial/index.ts'),
  'utf8',
);
const countryPage = readFileSync(join(root, 'src/pages/CountryDetail.tsx'), 'utf8');
const placesSitemap = readFileSync(join(root, 'functions/sitemap-places.xml.ts'), 'utf8');

describe('country quality programme contract', () => {
  it('fails closed for unpublished editorial content', () => {
    expect(migration).toContain("enrichment_status->'editorial'->>'state' = 'review'");
    expect(countryPage).toContain('publishedCountryEditorial(country');
    expect(countryPage).not.toMatch(/text=\{country\.editorial_long/);
  });

  it('keeps generated country prose and translations in review', () => {
    expect(editorialWorker).toContain("status: 'pending'");
    expect(editorialWorker).toContain("label: 'ILGA World Database'");
    expect(editorialWorker).toContain('source_ref: c.code');
    expect(editorialWorker).toContain('source_hash: sourceHash');
    expect(translationWorker).toContain("body.table === 'countries' && field === 'description'");
    expect(translationWorker).toContain("status: requiresReview ? 'pending' : 'approved'");
    expect(translationWorker).toContain(
      'for (const [i, t] of res.translations) translatedAt.set(i, t)',
    );
    expect(translationWorker).toContain('const t = translatedAt.get(index)');
  });

  it('exposes governed health and hard-gate functions', () => {
    expect(migration).toContain('function public.country_quality_health()');
    expect(migration).toContain('function public.country_quality_gate_checks()');
    expect(migration).toContain('COUNTRY_LINK_MISMATCH');
    expect(migration).toContain('COUNTRY_EDITORIAL_REVIEW_LEAK');
    expect(readinessMigration).toContain("'review_readiness'");
    expect(readinessMigration).toContain("'missing_evidence'");
  });

  it('reuses publication state for crawler controls', () => {
    expect(migration).toContain('view public.country_sitemap_entries');
    expect(placesSitemap).toMatch(/fetchRows\([\s\S]*?'country_sitemap_entries'/);
    expect(countryPage).toContain('noIndex: isNoindex');
    expect(countryPage).toContain('canonicalPath: country?.slug');
  });

  it('does not count the compatibility narrative twice', () => {
    const scoring = migration.slice(
      migration.indexOf('function public.country_completeness_value'),
      migration.indexOf('function public.run_country_completeness_recompute'),
    );
    expect(scoring).not.toContain('editorial_long');
    expect(scoring).toContain('*100.0/94.0');
  });
});
