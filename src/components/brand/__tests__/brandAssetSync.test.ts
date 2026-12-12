import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The brand renditions that must not drift apart.
 *
 * The logo is the "Never straight" mark (four track lines, one 45° bend) plus
 * the lowercase Anton wordmark with a station-ring period. It replaced the
 * wordmark-alone logo and the "Rainbow" app icon on 2026-12-12.
 *
 * Masters live in docs/brand/logo/. Each live copy must match its master
 * byte-for-byte in geometry, so a redraw in one place cannot silently diverge:
 *  - Wordmark.tsx inlines never-straight.svg (the full mark)
 *  - public/favicon.svg is never-straight-small.svg (the 16-32px cut)
 *  - scripts/generate-brand-assets.mjs rasterises from these files, never its
 *    own drawing.
 */

const ROOT = path.resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

function paths(src: string): string[] {
  return [...src.matchAll(/\bd="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
}
function fills(src: string): string[] {
  return [...src.matchAll(/<path fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1].toUpperCase());
}
function viewBox(src: string): string {
  const m = src.match(/viewBox="([^"]+)"/);
  if (!m) throw new Error('no viewBox found');
  return m[1];
}

const TRACK_ORDER = ['#FF1F8F', '#FFD500', '#2BE05A', '#00B4E6']; // pink, yellow, green, blue

const master = read('docs/brand/logo/never-straight.svg');
const masterSmall = read('docs/brand/logo/never-straight-small.svg');
const favicon = read('public/favicon.svg');
const wordmark = read('src/components/brand/Wordmark.tsx');
const script = read('scripts/generate-brand-assets.mjs');

describe('brand asset sync', () => {
  it('the component mark is the master, not a redraw', () => {
    // BANDS holds the four paths as string literals: ['fill-track-…', 'M…'].
    const markPaths = [...wordmark.matchAll(/'fill-track-[a-z]+',\s*'([^']+)'/g)].map((m) =>
      m[1].replace(/\s+/g, ' ').trim(),
    );
    expect(markPaths).toEqual(paths(master));
  });

  it('the component mark keeps the track order pink, yellow, green, blue', () => {
    const classes = [...wordmark.matchAll(/'(fill-track-[a-z]+)'/g)].map((m) => m[1]);
    expect(classes).toEqual([
      'fill-track-pink',
      'fill-track-yellow',
      'fill-track-green',
      'fill-track-blue',
    ]);
    expect(fills(master)).toEqual(TRACK_ORDER);
  });

  it('the favicon is the small-size cut, not the full mark', () => {
    expect(paths(favicon)).toEqual(paths(masterSmall));
    expect(fills(favicon)).toEqual(TRACK_ORDER);
    // Transparent: it has to work on light and dark browser tabs.
    expect(favicon).not.toMatch(/<rect/);
  });

  it('every mark box is square, so the resize cannot distort it', () => {
    for (const src of [master, masterSmall, favicon]) {
      const [, , w, h] = viewBox(src).split(/\s+/).map(Number);
      expect(w).toBe(h);
    }
  });

  it('the mark bends — hard rule #1 of the subway map', () => {
    // Every band runs through two arcs; a band without one is a straight stripe.
    for (const d of paths(master)) expect(d.match(/A/g)?.length).toBe(4);
  });

  it('no arc has a negative radius (a wider band than the bend can hold)', () => {
    for (const src of [master, masterSmall]) expect(src).not.toMatch(/A-/);
  });

  it('the generator draws nothing itself — it only rasterises the masters', () => {
    expect(paths(script)).toEqual([]);
    expect(script).toMatch(/docs\/brand\/logo\/never-straight\.svg/);
    expect(script).toMatch(/docs\/brand\/logo\/lockup\.svg/);
    expect(script).toMatch(/public\/favicon\.svg/);
  });
});
