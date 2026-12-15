import { describe, expect, it } from 'vitest';
import { FLYER_KINDS, flyerCampaign } from '../flyer';
import { buildFlyerDocument, PRINT_OUTPUTS, printPageSize } from '../flyerPrint';

const doc = (over: Partial<Parameters<typeof buildFlyerDocument>[0]> = {}) =>
  buildFlyerDocument({
    design: 'help',
    lang: 'en',
    kind: 'flyer-a6',
    output: 'single',
    qrSvg: '<svg id="qr"></svg>',
    shortUrl: 'https://queer.guide/go/zurich-help-en?qg_qr=1',
    origin: 'https://queer.guide',
    ...over,
  });
const qrCount = (html: string) => html.match(/id="qr"/g)?.length ?? 0;

describe('print documents', () => {
  it('lays out each sheet with the promised number of pieces', () => {
    expect(qrCount(doc({ kind: 'flyer-a6', output: 'sheet' }))).toBe(4);
    expect(qrCount(doc({ kind: 'flyer-a5', output: 'sheet' }))).toBe(2);
    expect(qrCount(doc({ kind: 'sticker-a8', output: 'sheet' }))).toBe(9);
    expect(qrCount(doc({ kind: 'flyer-dl', output: 'sheet' }))).toBe(3);
    expect(qrCount(doc({ kind: 'sticker-round', output: 'sheet' }))).toBe(12);
    expect(qrCount(doc({ kind: 'sticker-square', output: 'sheet' }))).toBe(15);
    for (const kind of FLYER_KINDS)
      for (const output of PRINT_OUTPUTS[kind])
        if (output.id !== 'sheet') expect(qrCount(doc({ kind, output: output.id }))).toBe(1);
  });

  it('names the page size each output prints on, bleed included', () => {
    expect(printPageSize('flyer-a6', 'single')).toEqual({ w: 107, h: 150 });
    expect(printPageSize('flyer-a5', 'single')).toEqual({ w: 150, h: 212 });
    expect(printPageSize('sticker-a8', 'single')).toEqual({ w: 54, h: 76 });
    expect(printPageSize('poster', 'a1')).toEqual({ w: 596, h: 842 });
    expect(printPageSize('flyer-dl', 'sheet')).toEqual({ w: 297, h: 210 });
    expect(printPageSize('sticker-round', 'single')).toEqual({ w: 76, h: 76 });
    expect(printPageSize('poster', 'a3')).toEqual({ w: 299, h: 422 });
    expect(printPageSize('poster', 'a2')).toEqual({ w: 422, h: 596 });
    expect(doc({ kind: 'poster', output: 'a2' })).toContain('size:422mm 596mm');
  });

  it('every sheet label matches the pieces it really prints', () => {
    expect(PRINT_OUTPUTS['flyer-a6'][0].label).toContain('4 per page');
    expect(PRINT_OUTPUTS['flyer-dl'][0].label).toContain('3 per page');
    expect(PRINT_OUTPUTS['sticker-round'][0].label).toContain('12 per page');
    expect(PRINT_OUTPUTS['sticker-square'][0].label).toContain('15 per page');
  });

  it('shows the short link without scheme or query, in the chosen language', () => {
    const html = doc();
    expect(html).toContain('queer.guide/go/zurich-help-en</span>');
    expect(html).toContain('You&#39;re not alone.');
    expect(html).toContain('<html lang="en">');
  });

  it('draws all four tracks for Pride and one track otherwise', () => {
    const tracks = (html: string) => html.match(/<path /g)?.length ?? 0;
    expect(tracks(doc({ design: 'pride', kind: 'poster', output: 'a3' }))).toBe(4);
    expect(tracks(doc({ design: 'events', kind: 'poster', output: 'a3' }))).toBe(1);
  });

  it('stamps the CSP nonce on the style block when one exists', () => {
    expect(doc({ nonce: 'abc' })).toContain('<style nonce="abc">');
    expect(doc()).toContain('<style>');
  });

  it('tags a non-A6 format in utm_medium so it is tracked apart', () => {
    expect(flyerCampaign('main', 'de', 'Zürich').utm_medium).toBe('print');
    expect(flyerCampaign('main', 'de', 'Zürich', '', 'sticker-round').utm_medium).toBe(
      'print-sticker-round',
    );
  });
});
