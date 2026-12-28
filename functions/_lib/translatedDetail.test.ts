/**
 * Country and city crawler pages serve the reader's translated description and
 * report which locales the row carries, so the middleware can give those locale
 * URLs their own canonical and hreflang.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveDetailRoute } from './detail';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' } as never;

afterEach(() => vi.unstubAllGlobals());

function stub(tables: Record<string, Record<string, unknown>[]>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.includes('/rpc/')) return new Response('null', { status: 200 });
      const table = u.pathname.split('/').pop() ?? '';
      return new Response(JSON.stringify(tables[table] ?? []), { status: 200 });
    }),
  );
}

const germany = {
  id: 'co1',
  name: 'Germany',
  slug: 'germany',
  code: 'DE',
  description: 'English description.',
  description_i18n: { de: 'Deutsche Beschreibung.', ja: '日本語の説明。', en: 'ignored', fr: '  ' },
  editorial_hook: 'English hook.',
  editorial_long: 'English long-form.',
  seo_indexable: true,
};

describe('translated country detail', () => {
  it('gives crawlers the year a marriage law came into force, not the year of the vote', async () => {
    stub({
      countries: [
        {
          ...germany,
          name: 'Switzerland',
          slug: 'switzerland',
          editorial_hook: 'Same-sex marriage legal since 2021',
          lgbti_same_sex_unions: '{"marriage":"Yes","marriage_since":2022}',
        },
      ],
    });
    const detail = await resolveDetailRoute(ENV, '/country/switzerland', null);
    expect(detail?.meta.description).toBe('Same-sex marriage legal since 2022');
  });

  it('serves the translated description to a translated locale', async () => {
    stub({ countries: [germany] });
    const detail = await resolveDetailRoute(ENV, '/country/germany', 'de');
    expect(detail?.body).toContain('Deutsche Beschreibung.');
    expect(detail?.body).not.toContain('English long-form.');
    expect(detail?.meta.description).toContain('Deutsche Beschreibung.');
  });

  it('lists only the non-empty, non-English translations', async () => {
    stub({ countries: [germany] });
    const detail = await resolveDetailRoute(ENV, '/country/germany', null);
    expect(detail?.translatedLocales).toEqual(['de', 'ja']);
  });

  it('keeps the English long-form for an untranslated locale', async () => {
    stub({ countries: [germany] });
    const detail = await resolveDetailRoute(ENV, '/country/germany', 'ko');
    expect(detail?.body).toContain('English long-form.');
    expect(detail?.meta.description).toContain('English hook.');
  });
});

describe('translated city detail', () => {
  it('serves the translated description and reports its locales', async () => {
    stub({
      cities: [
        {
          id: 'c1',
          name: 'Berlin',
          slug: 'berlin',
          description: 'English city description.',
          description_i18n: { de: 'Deutsche Stadtbeschreibung.' },
          seo_indexable: true,
          shell_status: 'real',
        },
      ],
    });
    const detail = await resolveDetailRoute(ENV, '/city/berlin', 'de');
    expect(detail?.body).toContain('Deutsche Stadtbeschreibung.');
    expect(detail?.body).not.toContain('English city description.');
    expect(detail?.translatedLocales).toEqual(['de']);
  });
});
