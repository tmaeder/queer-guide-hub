import { describe, it, expect } from 'vitest';
import { translatedRouteHead } from './translatedRoutes';
import { SUPPORTED_LOCALES } from './routeMeta';

describe('translatedRouteHead', () => {
  it('gives a translated route its own canonical and localised meta', () => {
    const head = translatedRouteHead('/tags/sti-guide', 'de')!;
    expect(head.canonical).toBe('https://queer.guide/de/tags/sti-guide');
    expect(head.meta?.title).toMatch(/STI-Leitfaden/);
  });

  it('keeps English meta for the default locale and lists every sibling plus x-default', () => {
    const head = translatedRouteHead('/tags/interactions', null)!;
    expect(head.canonical).toBe('https://queer.guide/tags/interactions');
    expect(head.meta).toBeUndefined();
    expect(head.alternates).toHaveLength(SUPPORTED_LOCALES.length + 1);
    expect(head.alternates).toContain(
      '<link rel="alternate" hreflang="ja" href="https://queer.guide/ja/tags/interactions">',
    );
    expect(head.alternates.at(-1)).toContain(
      'hreflang="x-default" href="https://queer.guide/tags/interactions"',
    );
  });

  it('has a title and description for every non-default locale on both routes', () => {
    for (const path of ['/tags/interactions', '/tags/sti-guide'])
      for (const l of SUPPORTED_LOCALES.filter((x) => x !== 'en')) {
        const m = translatedRouteHead(path, l)!.meta;
        expect(m?.title, `${path} ${l}`).toMatch(/\| Queer Guide$/);
        expect(m?.description.length, `${path} ${l}`).toBeGreaterThan(20);
      }
  });

  it('leaves every other route to the English canonical', () => {
    expect(translatedRouteHead('/tags', 'de')).toBeNull();
    expect(translatedRouteHead('/venues/some-bar', 'fr')).toBeNull();
  });
});
