import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { STICKER_PACKS } from '../chatStickers';
import { PART_MOVES, stickerEntrance } from '../stickerMotion';
import STICKER_PARTS from '../stickerParts.json';

const parts = STICKER_PARTS as Record<string, { move: string; z: string }[]>;
const chatKeys = STICKER_PACKS.filter((p) => p.id !== 'hanky').flatMap((p) =>
  p.stickers.map((s) => `${p.id}/${s.id}`),
);

describe('animated sticker parts', () => {
  it('animates every chat sticker', () => {
    expect(chatKeys.filter((k) => !parts[k])).toEqual([]);
  });

  it('only names moves that exist', () => {
    const moves = new Set(
      Object.values(parts)
        .flat()
        .map((p) => p.move),
    );
    expect([...moves].filter((m) => !(m in PART_MOVES))).toEqual([]);
  });

  it('ships every layer the manifest lists', () => {
    const missing = Object.entries(parts).flatMap(([k, ps]) =>
      ['paper', 'base', ...ps.map((_, i) => `p${i}`)]
        .filter((f) => !existsSync(`public/stickers/${k}/${f}.webp`))
        .map((f) => `${k}/${f}`),
    );
    expect(missing).toEqual([]);
  });

  it('unfurls flags and stamps slogans', () => {
    expect(stickerEntrance('flags').k).toHaveProperty('scaleX');
    expect(stickerEntrance('slogans-2').k).not.toHaveProperty('rotate');
  });
});
