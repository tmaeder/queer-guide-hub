import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The cookie consent bar is fixed to the bottom of the viewport at --z-sticky
// on a first visit. The search plate used z-50, so on a phone the bar covered
// the bottom of the open search dialog and swallowed taps meant for it ("Browse
// everything" in e2e/a11y-header.spec.ts timed out on every attempt). The plate
// and its scrim must sit on the modal layer, above the bar.

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const search = read('src/components/search/UniversalSearchBar.tsx');
const banner = read('src/components/privacy/CookieConsentBanner.tsx');
const css = read('src/index.css');

const layer = (name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*(\\d+);`));
  expect(m, `--${name} must be defined in src/index.css`).not.toBeNull();
  return Number(m![1]);
};

describe('the search dialog sits above the cookie consent bar', () => {
  it('uses the modal layer for both the scrim and the plate', () => {
    const overlay = search.match(/<DialogPrimitive\.Overlay className="([^"]+)"/);
    const content = search.match(/<DialogPrimitive\.Content\s+className="([^"]+)"/);
    expect(overlay?.[1]).toContain('z-[var(--z-modal)]');
    expect(content?.[1]).toContain('z-[var(--z-modal)]');
    expect(overlay?.[1]).not.toMatch(/\bz-\d/);
    expect(content?.[1]).not.toMatch(/\bz-\d/);
  });

  it('the consent bar stays on the sticky layer, below the modal layer', () => {
    expect(banner).toContain('z-[var(--z-sticky)]');
    expect(layer('z-modal')).toBeGreaterThan(layer('z-sticky'));
  });
});
