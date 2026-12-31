import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STICKER_PACKS, resolveSticker, stickerCode, stickerPreview } from '../chatStickers';

describe('chat stickers', () => {
  it('ships an image for every sticker in every pack', () => {
    const all = STICKER_PACKS.flatMap((p) => p.stickers.map((s) => `${p.id}/${s.id}`));
    expect(all.length).toBeGreaterThan(150);
    expect(new Set(all).size).toBe(all.length);
    for (const path of all)
      expect(existsSync(resolve(__dirname, '../../../public/stickers', `${path}.webp`)), path).toBe(
        true,
      );
  });

  it('resolves a sticker code to its image and label', () => {
    const pack = STICKER_PACKS[0],
      s = pack.stickers[0];
    expect(resolveSticker(stickerCode(pack.id, s.id))).toEqual({
      src: `/stickers/${pack.id}/${s.id}.webp`,
      label: s.label,
    });
    expect(stickerPreview(stickerCode(pack.id, s.id))).toBe(`Sticker: ${s.label}`);
  });

  it('leaves old emoji stickers and unknown codes as text', () => {
    expect(resolveSticker('🏳️‍🌈')).toBeNull();
    expect(resolveSticker('qgs:nope/nothing')).toBeNull();
    expect(resolveSticker('qgs:../../etc')).toBeNull();
    expect(stickerPreview('hello')).toBe('hello');
  });
});
