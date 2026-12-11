import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MIGRATION = 'supabase/migrations/99991797007401_legal_governance_pages.sql';
const sql = readFileSync(MIGRATION, 'utf8');

// Each page is converted from a repository file; the file stays the source.
const PAGES: [file: string, slug: string][] = [
  ['DATA-LICENSE.md', 'data-licence'],
  ['TRADEMARKS.md', 'trademarks'],
  ['CODE_OF_CONDUCT.md', 'code-of-conduct'],
  ['SECURITY.md', 'security-policy'],
  ['GOVERNANCE.md', 'governance'],
  ['CONTRIBUTING.md', 'contributing'],
];

const bodyOf = (slug: string) => {
  const at = sql.indexOf(`('${slug}', 'page', 'legal'`);
  expect(at, slug).toBeGreaterThan(0);
  return sql.slice(at, sql.indexOf('$DOC$,', sql.indexOf('$DOC$', at) + 5));
};

describe('licence and governance pages', () => {
  it('creates all seven pages under /legal, published', () => {
    for (const slug of [...PAGES.map(([, s]) => s), 'code-licence']) bodyOf(slug);
    expect(sql).toMatch(/'published', 'public'/);
    expect(sql).toMatch(/on conflict \(slug\) do nothing/);
  });

  it('carries every section heading of its repository file (drift check)', () => {
    for (const [file, slug] of PAGES) {
      const body = bodyOf(slug);
      const headings = [...readFileSync(file, 'utf8').matchAll(/^#{2,3} (.+)$/gm)].map((m) =>
        m[1].trim(),
      );
      expect(headings.length, file).toBeGreaterThan(0);
      for (const h of headings) expect(body, `${file}: ${h}`).toContain(`>${h}</h`);
    }
  });

  it('carries the AGPL text of LICENSE', () => {
    const body = bodyOf('code-licence');
    const licence = readFileSync('LICENSE', 'utf8');
    for (const marker of [
      '13. Remote Network Interaction',
      '17. Interpretation of Sections 15 and 16.',
    ]) {
      expect(licence).toContain(marker);
      expect(body).toContain(marker);
    }
  });

  it('every page is routed and in the sitemap metadata', () => {
    const routes = readFileSync('src/routes.tsx', 'utf8');
    const meta = readFileSync('functions/_lib/routeMeta.ts', 'utf8');
    for (const slug of [...PAGES.map(([, s]) => s), 'code-licence']) {
      expect(routes).toContain(
        `<Route path="${slug}" element={<CMSRoutePage slug="${slug}" />} />`,
      );
      expect(meta).toContain(`'/${slug}': {`);
    }
  });
});
