import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { legacyPathEdgeLocation } from './legacyPathRedirect';

const loc = (path: string, locale = 'en', search = '') =>
  legacyPathEdgeLocation(path, locale, 'en', search);

describe('legacy path edge redirects', () => {
  it.each([
    ['/places/seattle', '/city/seattle'],
    ['/places/wellington/', '/city/wellington'],
    ['/cities/seattle', '/city/seattle'],
    ['/countries/germany', '/country/germany'],
    ['/rights/marriage', '/tags/rights-by-country/marriage'],
    ['/villages/sitges', '/city/sitges'],
    ['/villages/hudson-ny', '/city/hudson'],
  ])('%s -> %s', (from, to) => {
    expect(loc(from)).toBe(to);
  });

  it('keeps the locale prefix and the query string', () => {
    expect(loc('/places/seattle', 'de')).toBe('/de/city/seattle');
    expect(loc('/villages/pine-city', 'es')).toBe('/es/city/pine-city');
    expect(loc('/countries/germany', 'en', '?utm_source=x')).toBe('/country/germany?utm_source=x');
  });

  it('never rewrites real routes or unmerged villages', () => {
    expect(loc('/cities/compare')).toBeNull();
    expect(loc('/villages/castro-district')).toBeNull();
    expect(loc('/places')).toBeNull();
    expect(loc('/city/seattle')).toBeNull();
    expect(loc('/places/a/b')).toBeNull();
  });

  it('runs in the middleware before the unknown-path 404', () => {
    const src = readFileSync('functions/_middleware.ts', 'utf8');
    const redirectAt = src.indexOf('legacyPathEdgeLocation(basePath');
    const unknownAt = src.indexOf('if (!isKnownAppPath(cleanPath) && !isDetailPath(cleanPath))');
    expect(redirectAt).toBeGreaterThan(0);
    expect(unknownAt).toBeGreaterThan(redirectAt);
  });
});
