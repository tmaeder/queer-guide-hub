import { describe, expect, it } from 'vitest';
import { buildFlyerDocument, flyerCampaign, flyerSlug, FLYER_TARGETS } from '../flyer';
import { buildCampaignDestination } from '../linkTools';
import { validateSlug } from '../validation';

describe('flyer tracking', () => {
  it('gives every city and spot its own valid short-link slug', () => {
    expect(flyerSlug('events', 'de', 'Zürich')).toBe('flyer-events-zurich');
    expect(flyerSlug('help', 'en', 'Köln', 'CSD Straße')).toBe('flyer-help-koln-csd-strasse-en');
    const long = flyerSlug('venues', 'en', 'x'.repeat(80), 'y'.repeat(80));
    expect(validateSlug(long).valid).toBe(true);
    expect(long).toHaveLength(64);
    expect(long.endsWith('-en')).toBe(true);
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
