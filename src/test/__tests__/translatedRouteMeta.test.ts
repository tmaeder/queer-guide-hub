import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TRANSLATED_ROUTES } from '../../../functions/_lib/translatedRoutes';
import { STATIC_ROUTE_META, SUPPORTED_LOCALES } from '../../../functions/_lib/routeMeta';

// The edge serves crawlers a localised title/description for these routes;
// the page sets its own through t() once it renders. Both must say the same
// thing, or a rendering crawler sees one title and a non-rendering one another.
const NS: Record<string, string> = {
  '/tags/interactions': 'interactions',
  '/tags/sti-guide': 'stiGuide',
};
const locale = (l: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../../i18n/locales/${l}.json`), 'utf8'));

describe('translated route meta: edge and locale files agree', () => {
  it('keeps Sex & relationships metadata aligned in every locale', () => {
    for (const language of SUPPORTED_LOCALES) {
      const copy = locale(language).sexRelationships;
      const edge =
        language === 'en'
          ? STATIC_ROUTE_META['/tags/sex-relationships']
          : TRANSLATED_ROUTES['/tags/sex-relationships'][language];
      expect({ title: `${copy.metaTitle} | Queer Guide`, description: copy.lede }).toEqual(edge);
    }
  });
  it('keeps the Health resource index metadata aligned in every locale', () => {
    for (const language of SUPPORTED_LOCALES) {
      const health = locale(language).health;
      const edge =
        language === 'en'
          ? STATIC_ROUTE_META['/tags/health']
          : TRANSLATED_ROUTES['/tags/health'][language];
      expect({ title: `${health.metaTitle} | Queer Guide`, description: health.lede }).toEqual(
        edge,
      );
    }
  });
  for (const [route, ns] of Object.entries(NS)) {
    it(`${route} in English matches routeMeta`, () => {
      expect(locale('en')[ns].meta).toEqual({
        title: STATIC_ROUTE_META[route].title,
        description: STATIC_ROUTE_META[route].description,
      });
    });
    for (const l of SUPPORTED_LOCALES.filter((x) => x !== 'en')) {
      it(`${route} in ${l} matches translatedRoutes`, () => {
        expect(locale(l)[ns].meta).toEqual(TRANSLATED_ROUTES[route][l]);
      });
    }
  }
});
