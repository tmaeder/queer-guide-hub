import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { STICKER_PACKS } from '../chatStickers';
import { PART_MOVES, stickerEntrance } from '../stickerMotion';
import STICKER_PARTS from '../stickerParts.json';

const layers = STICKER_PARTS as Record<string, { order: string[]; parts: { move: string }[] }>;
const chatKeys = STICKER_PACKS.filter((p) => p.id !== 'hanky').flatMap((p) =>
  p.stickers.map((s) => `${p.id}/${s.id}`),
);

describe('animated sticker parts', () => {
  it('animates every chat sticker', () => {
    expect(chatKeys.filter((k) => !layers[k]?.parts.length)).toEqual([]);
  });

  it('only names moves that exist', () => {
    const moves = new Set(Object.values(layers).flatMap((l) => l.parts.map((p) => p.move)));
    expect([...moves].filter((m) => !(m in PART_MOVES))).toEqual([]);
  });

  it('ships every layer the manifest lists', () => {
    const missing = Object.entries(layers).flatMap(([k, l]) =>
      ['paper', ...l.order]
        .filter((f) => !existsSync(`public/stickers/${k}/${f}.webp`))
        .map((f) => `${k}/${f}`),
    );
    expect(missing).toEqual([]);
  });

  it('lists each moving part once in the layer order', () => {
    for (const [k, l] of Object.entries(layers))
      expect(l.order.filter((n) => n[0] === 'p').sort(), k).toEqual(
        l.parts.map((_, i) => `p${i}`).sort(),
      );
  });

  it('keeps the fork and knife under the text they are drawn under', () => {
    expect(layers['slogans-18-2/cock-hungry'].order.at(-1)).toMatch(/^b/);
  });

  it('unfurls flags and stamps slogans', () => {
    expect(stickerEntrance('flags').k).toHaveProperty('scaleX');
    expect(stickerEntrance('slogans-2').k).not.toHaveProperty('rotate');
  });
});
