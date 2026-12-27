import { describe, expect, it } from 'vitest';
import { descriptionContent, descriptionSummary, descriptionToText } from '../descriptionText';
import { organizationMeta } from '../organizationMeta';
import { isbnFromUrl } from '../marketplaceListingKind';
import { buildVenueJsonLd, buildVenueMeta } from '@/pages/VenueDetail.meta';
import { orgAboutText, orgLeadText } from '@/pages/OrganizationDetail.parts';

const HTML =
  '<p>Checkpoint is a health centre.</p><p>Walk in on <strong>Tuesdays</strong> &amp; Fridays.</p>';
const PLAIN = 'Checkpoint is a health centre.\n\nWalk in on Tuesdays & Fridays.';

describe('descriptionToText', () => {
  it('turns stored HTML into paragraphs of text', () => {
    expect(descriptionToText(HTML)).toBe(PLAIN);
    expect(descriptionToText('<p>One<br>two</p>\n<p></p>\n<ul><li>a</li><li>b</li></ul>')).toBe(
      'One\ntwo\n\na\nb',
    );
  });

  it('leaves plain text alone, angle brackets included', () => {
    for (const text of ['Sizes < 5 and > 3', 'We <3 you', 'a\nb\n\nc', 'x <= y']) {
      expect(descriptionToText(text)).toBe(text);
    }
    expect(descriptionToText('Bed &amp; breakfast')).toBe('Bed & breakfast');
    expect(descriptionToText(null)).toBe('');
  });

  it('reads markup a feed stored entity-encoded', () => {
    expect(descriptionToText('&lt;p&gt;Hello&lt;/p&gt;')).toBe('Hello');
  });
});

describe('descriptionContent', () => {
  it('is HTML only where the formatting says something', () => {
    expect(descriptionContent('<p>One</p><p>Two</p>')).toEqual({
      kind: 'text',
      text: 'One\n\nTwo',
    });
    expect(descriptionContent(HTML).kind).toBe('html');
    expect(descriptionContent('Plain').kind).toBe('text');
  });
});

describe('meta descriptions and JSON-LD', () => {
  const noTags = (value: unknown) => expect(JSON.stringify(value)).not.toMatch(/<\/?\w|&amp;|&lt;/);

  it('venue', () => {
    const venue = { id: 'v', slug: 'checkpoint', name: 'Checkpoint', description: HTML } as never;
    noTags(buildVenueMeta(venue));
    const ld = buildVenueJsonLd(venue, { ratingValue: 0, ratingCount: 0 });
    noTags(ld);
    expect(ld.description).toBe(descriptionSummary(HTML));
  });

  it('organisation, without gluing two paragraphs together', () => {
    const meta = organizationMeta({ name: 'Checkpoint', description: HTML }, '/organizations/c');
    noTags(meta);
    expect(meta.description).toContain('centre. Walk in');
  });

  it('the organisation lead is text and the body appears only when it adds something', () => {
    const org = { editorial_hook: null, editorial_long: null, description: HTML };
    expect(orgLeadText(org)).toBe('Checkpoint is a health centre.');
    expect(orgAboutText(org)).toBe(HTML);
    expect(orgAboutText({ ...org, description: '<p>One sentence.</p>' })).toBeNull();
  });
});

describe('isbnFromUrl', () => {
  it('reads an ISBN at the end of a product path, checksum required', () => {
    const shop = 'https://salzgeber.shop/x/1004-anders-als-die-andern-';
    expect(isbnFromUrl(`${shop}9783939542490.html`)).toBe('9783939542490');
    expect(isbnFromUrl(`${shop}9783939542491.html`)).toBeNull();
    expect(isbnFromUrl('https://shop.example/p/9783939542490-extra/item')).toBeNull();
    expect(isbnFromUrl('https://shop.example/a-isbn-9783863005092')).toBe('9783863005092');
  });
});
