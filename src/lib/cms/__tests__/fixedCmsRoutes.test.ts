import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXED_CMS_ROUTE_SLUGS, isFixedCmsRouteSlug } from '../fixedCmsRoutes';

describe('FIXED_CMS_ROUTE_SLUGS', () => {
  it('matches exactly the CMSRoutePage routes declared in routes.tsx', () => {
    const src = readFileSync(resolve(__dirname, '../../../routes.tsx'), 'utf8');
    const declared = [...src.matchAll(/<CMSRoutePage slug="([^"]+)"/g)].map((m) => m[1]);
    expect(declared.length).toBeGreaterThan(5);
    expect([...declared].sort()).toEqual([...FIXED_CMS_ROUTE_SLUGS].sort());
  });

  it('recognises fixed slugs case-insensitively and nothing else', () => {
    expect(isFixedCmsRouteSlug('Privacy')).toBe(true);
    expect(isFixedCmsRouteSlug('about')).toBe(false);
    expect(isFixedCmsRouteSlug(undefined)).toBe(false);
  });
});
