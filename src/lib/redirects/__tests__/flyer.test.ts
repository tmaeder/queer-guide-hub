import { describe, expect, it } from 'vitest';
import {
  buildFlyerDocument,
  flyerCampaign,
  flyerSlug,
  FLYER_TARGETS,
  parseFlyerLink,
} from '../flyer';
import { buildCampaignDestination } from '../linkTools';
import { validateSlug } from '../validation';

describe('flyer tracking', () => {
  it('gives every city and spot its own valid short-link slug', () => {
    expect(flyerSlug('main', 'de', 'Zürich')).toBe('zurich');
    expect(flyerSlug('events', 'de', 'Zürich')).toBe('zurich-events');
    expect(flyerSlug('main', 'en', 'Zürich')).toBe('zurich-en');
    expect(flyerSlug('help', 'en', 'Köln', 'CSD Straße')).toBe('koln-csd-strasse-help-en');
    const long = flyerSlug('venues', 'en', 'x'.repeat(80), 'y'.repeat(80));
    expect(validateSlug(long).valid).toBe(true);
    expect(long).toHaveLength(64);
    expect(long.endsWith('-venues-en')).toBe(true);
    expect(flyerSlug('venues', 'de', 'x'.repeat(80), 'y'.repeat(80))).not.toBe(long);
  });

  it('carries the distribution city and spot into the campaign tags', () => {
    const target = buildCampaignDestination(
      FLYER_TARGETS.events,
      flyerCampaign('events', 'de', 'São Paulo', 'Parada'),
      [],
    );
    const url = new URL(target, 'https://queer.guide');
    expect(url.pathname).toBe('/events');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      utm_source: 'flyer',
      utm_medium: 'print',
      utm_campaign: 'flyer-events-de',
      utm_content: 'sao-paulo',
      utm_term: 'parada',
    });
    expect(flyerCampaign('main', 'en', 'Berlin')).not.toHaveProperty('utm_term');
  });
});

describe('flyer document', () => {
  const doc = (format: 'a4' | 'a6', nonce?: string) =>
    buildFlyerDocument({
      design: 'help',
      lang: 'en',
      format,
      qrSvg: '<svg id="qr"></svg>',
      shortUrl: 'https://queer.guide/go/flyer-help-zurich-en?qg_qr=1',
      origin: 'https://queer.guide',
      nonce,
    });

  it('prints four flyers per A4 sheet and one per A6 page', () => {
    expect(doc('a4').match(/id="qr"/g)).toHaveLength(4);
    expect(doc('a6').match(/id="qr"/g)).toHaveLength(1);
    expect(doc('a4')).toContain('size:210mm 297mm');
    expect(doc('a6')).toContain('size:111mm 154mm');
  });

  it('shows the short link without scheme or query, in the chosen language', () => {
    const html = doc('a6');
    expect(html).toContain('queer.guide/go/flyer-help-zurich-en</span>');
    expect(html).toContain('You&#39;re not alone.');
    expect(html).toContain('<html lang="en">');
  });

  it('stamps the CSP nonce on the style block when one exists', () => {
    expect(doc('a6', 'abc')).toContain('<style nonce="abc">');
    expect(doc('a6')).toContain('<style>');
  });
});

describe('parseFlyerLink', () => {
  const row = (over: Partial<Parameters<typeof parseFlyerLink>[0]> = {}) => ({
    id: 'r1',
    slug: 'flyer-events-zurich-heaven-en',
    target:
      '/events?utm_source=flyer&utm_medium=print&utm_campaign=flyer-events-en&utm_content=zurich&utm_term=heaven-bar',
    click_count: 7,
    created_at: '2026-12-11T20:00:00Z',
    is_enabled: true,
    domain_id: null,
    domain_hostname: null,
    is_domain_root: false,
    ...over,
  });

  it('reads design, language, city and spot back from the campaign tags', () => {
    expect(parseFlyerLink(row())).toMatchObject({
      design: 'events',
      lang: 'en',
      city: 'Zurich',
      spot: 'Heaven Bar',
      scans: 7,
      enabled: true,
      shortUrl: 'https://queer.guide/go/flyer-events-zurich-heaven-en',
    });
  });

  it('builds the short URL the way redirect_management_link does', () => {
    expect(
      parseFlyerLink(row({ domain_id: 'd1', domain_hostname: 'go.example.org' }))?.shortUrl,
    ).toBe('https://go.example.org/flyer-events-zurich-heaven-en');
    // A hostname without a domain id is ignored, exactly as the server does.
    expect(parseFlyerLink(row({ domain_hostname: 'go.example.org' }))?.shortUrl).toBe(
      'https://queer.guide/go/flyer-events-zurich-heaven-en',
    );
  });

  it('rejects links that are not flyers', () => {
    expect(parseFlyerLink(row({ target: '/events?utm_campaign=summer-sale' }))).toBeNull();
    expect(parseFlyerLink(row({ target: '/events?utm_campaign=flyer-unknown-en' }))).toBeNull();
    expect(parseFlyerLink(row({ slug: null }))).toBeNull();
  });
});
