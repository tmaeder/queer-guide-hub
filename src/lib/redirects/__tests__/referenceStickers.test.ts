import { describe, expect, it } from 'vitest';
import { PRIDE_FLAGS, HANKY_CODE } from '@/lib/flags';
import { flagSticker, hankySticker, buildReferenceStickerDocument } from '../referenceStickers';

const doc = (stickers = PRIDE_FLAGS.map(flagSticker), output: 'single' | 'sheet' = 'single') =>
  buildReferenceStickerDocument({
    stickers,
    output,
    origin: 'https://queer.guide',
    nonce: 'print-nonce',
  });

function pages(html: string) {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('branded reference stickers', () => {
  it('prints every flag once, with its complete vector artwork and branding', () => {
    const document = pages(doc());
    expect(document.querySelectorAll('.page')).toHaveLength(PRIDE_FLAGS.length);
    const stickers = [...document.querySelectorAll('.sticker')];
    expect(stickers).toHaveLength(PRIDE_FLAGS.length);
    PRIDE_FLAGS.forEach((flag, i) => {
      expect(stickers[i].querySelector('h1')?.textContent).toBe(flag.nameEn);
      expect(stickers[i].querySelector('.brand')?.textContent).toBe('queer.guide');
      expect(stickers[i].querySelectorAll('svg rect')).toHaveLength(flag.stripes.length);
      if (flag.overlay)
        expect(stickers[i].querySelector('svg')!.children.length).toBeGreaterThan(
          flag.stripes.length,
        );
    });
  });

  it('prints all classic and extended hanky entries with meanings and pocket convention', () => {
    const document = pages(doc(HANKY_CODE.map((entry) => hankySticker(entry))));
    expect(document.querySelectorAll('.sticker')).toHaveLength(HANKY_CODE.length);
    HANKY_CODE.forEach((entry, i) => {
      const sticker = document.querySelectorAll('.sticker')[i];
      expect(sticker.textContent).toContain(entry.colorEn);
      expect(sticker.textContent).toContain(entry.meaningEn);
      expect(sticker.textContent).toContain('Left: giving · Right: receiving');
      expect(sticker.querySelector('.brand')?.textContent).toBe('queer.guide');
    });
  });

  it('keeps left and right variants distinct', () => {
    const entry = HANKY_CODE[0];
    expect(hankySticker(entry, 'left').convention).toBe('Left pocket · giving');
    expect(hankySticker(entry, 'right').convention).toBe('Right pocket · receiving');
    expect(hankySticker(entry, 'left').artwork).not.toBe(hankySticker(entry, 'right').artwork);
  });

  it('paginates mixed sheets without losing the final partial page', () => {
    const stickers = [
      ...PRIDE_FLAGS.map(flagSticker),
      ...HANKY_CODE.map((entry) => hankySticker(entry)),
    ];
    const document = pages(doc(stickers, 'sheet'));
    expect(document.querySelectorAll('.page')).toHaveLength(Math.ceil(stickers.length / 15));
    expect(document.querySelectorAll('.sticker')).toHaveLength(stickers.length);
    expect(doc(stickers, 'sheet')).toContain('size:210mm 297mm');
  });

  it('uses exact 52 mm file pages, no crop marks, nonce, and escapes labels', () => {
    const html = doc([{ id: 'test', name: '<img src=x onerror=bad()>', artwork: '<svg></svg>' }]);
    expect(html).toContain('size:52mm 52mm');
    expect(html).toContain('<style nonce="print-nonce">');
    expect(html).not.toContain('dashed');
    expect(pages(html).querySelector('img')).toBeNull();
    expect(() => doc([])).toThrow('Select at least one sticker');
  });
});
