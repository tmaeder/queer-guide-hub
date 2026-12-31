import { describe, expect, it } from 'vitest';
import { STICKER_PACKS } from '../chatStickers';
import { STICKER_MOVES, stickerMotion } from '../stickerMotion';

const keys = new Set(STICKER_PACKS.flatMap((p) => p.stickers.map((s) => `${p.id}/${s.id}`)));

describe('stickerMotion', () => {
  it('only maps stickers that exist', () => {
    for (const key of Object.keys(STICKER_MOVES)) expect(keys.has(key), key).toBe(true);
  });

  it('gives most stickers their own move rather than the pack default', () => {
    const mapped = [...keys].filter((k) => k in STICKER_MOVES || k.startsWith('flags/'));
    expect(mapped.length / keys.size).toBeGreaterThan(0.8);
  });

  it('matches moves to motifs', () => {
    const play = (k: string) => stickerMotion(`/stickers/${k}.webp`).play;
    expect(play('kink/flogger')).toHaveProperty('rotate');
    expect(play('kink-2/candle')).toHaveProperty('opacity');
    expect(stickerMotion('/stickers/kink/collar.webp').origin).toBe('50% 0%');
    expect(stickerMotion('/stickers/flags/rainbow-pride.webp').enter).toHaveProperty('scaleX');
    expect(stickerMotion('/stickers/slogans/woof.webp').enter).not.toHaveProperty('rotate');
  });
});
