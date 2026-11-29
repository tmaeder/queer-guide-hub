import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetHelpCache,
  helpCountryCodes,
  helpCountryName,
  resolveHelpCountryRoute,
  type HelpLine,
} from './helpCountry';
import type { Env } from './sitemap';

const env = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_ANON_KEY: 'k',
} as unknown as Env;

// Shaped like cms_pages 'help' body_json.hotlines on 2026-11-20.
const LINES: HelpLine[] = [
  {
    name: 'TelefonSeelsorge',
    country: 'DE',
    phone: '0800 111 0 111',
    hours: '24/7',
    url: 'https://www.telefonseelsorge.de',
    link_status: 'live',
    free: true,
    anonymous: true,
    verified_at: '2026-11-10',
    description: 'Kostenlose, anonyme Krisenberatung <rund um die Uhr>.',
  },
  { name: 'Dead-link line', country: 'DE', url: 'https://gone.example', link_status: 'broken' },
  { name: 'Trevor', country: 'US', phone: '1-866-488-7386' },
  { name: 'Global line', country: 'INT' },
];

function stubLines(lines: unknown, ok = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ok
        ? new Response(JSON.stringify([{ body_json: { hotlines: lines } }]))
        : new Response('down', { status: 503 }),
    ),
  );
}

beforeEach(() => _resetHelpCache());
afterEach(() => vi.unstubAllGlobals());

describe('resolveHelpCountryRoute', () => {
  it('ignores other paths', async () => {
    expect(await resolveHelpCountryRoute(env, '/help')).toBeNull();
    expect(await resolveHelpCountryRoute(env, '/help/de/extra')).toBeNull();
    expect(await resolveHelpCountryRoute(env, '/venues/de')).toBeNull();
  });

  it('301s an uppercase code to the lowercase canonical', async () => {
    expect(await resolveHelpCountryRoute(env, '/help/DE')).toEqual({
      status: 301,
      location: '/help/de',
    });
  });

  it('404s a code with no lines', async () => {
    stubLines(LINES);
    expect(await resolveHelpCountryRoute(env, '/help/zz')).toEqual({ status: 404 });
  });

  it('fails open (null, so the SPA renders) when the lines cannot be read', async () => {
    stubLines(null, false);
    expect(await resolveHelpCountryRoute(env, '/help/de')).toBeNull();
    stubLines([]);
    expect(await resolveHelpCountryRoute(env, '/help/de')).toBeNull();
  });

  it('serves a country head and a body listing that country only', async () => {
    stubLines(LINES);
    const r = await resolveHelpCountryRoute(env, '/help/de');
    expect(r?.status).toBe(200);
    if (r?.status !== 200) return;
    expect(r.detail.meta.title).toBe('LGBTQ+ help and crisis lines in Germany | Queer Guide');
    expect(r.detail.meta.description).toMatch(/^2 support and crisis lines .* in Germany/);
    expect(r.detail.indexable).toBe(true);
    const body = r.detail.body;
    expect(body).toContain('TelefonSeelsorge');
    expect(body).toContain('href="tel:08001110111"');
    expect(body).toContain('Checked 2026-11-10.');
    expect(body).not.toContain('Trevor');
    // Markup in CMS text is escaped, never injected.
    expect(body).toContain('&lt;rund um die Uhr&gt;');
    // A broken URL is left out, as the SPA does.
    expect(body).not.toContain('gone.example');
    // Links to the other countries that have lines.
    expect(body).toContain('href="/help/us"');
    expect(body).toContain('href="/help/int"');
    expect(body).not.toContain('href="/help/de"');
  });

  it('caches a successful read', async () => {
    stubLines(LINES);
    await resolveHelpCountryRoute(env, '/help/de');
    await resolveHelpCountryRoute(env, '/help/us');
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });
});

describe('helpers', () => {
  it('lists each country with lines once, lowercase', () => {
    expect(helpCountryCodes(LINES)).toEqual(['de', 'int', 'us']);
  });

  it('names countries in English and INT as International', () => {
    expect(helpCountryName('de')).toBe('Germany');
    expect(helpCountryName('INT')).toBe('International');
  });
});
