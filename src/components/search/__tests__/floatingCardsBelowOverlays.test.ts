import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The cookie consent bar and the app install card are pinned to the bottom of
// the viewport. They sat at --z-sticky (100), above every dialog, sheet and
// popover (z-50), so on a phone a first visit's consent bar covered the bottom
// of whatever dialog opened and took its taps ("Browse everything" in the
// search dialog timed out on every attempt in e2e/a11y-header.spec.ts). The
// cards now sit on --z-floating-card: above the floating controls they must
// stay above, below every overlay.

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const css = read('src/index.css');

const token = (name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*(\\d+);`));
  expect(m, `--${name} must be defined in src/index.css`).not.toBeNull();
  return Number(m![1]);
};

/** Numeric z-index of every z-* class in a file (`z-50`, `z-[45]`, `z-[var(--z-x)]`). */
function layers(path: string): number[] {
  // Comments are stripped: they mention old values ("not 1099", "z-50").
  const src = read(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  return [...src.matchAll(/\bz-(\d+|\[(\d+)\]|\[var\(--([a-z-]+)\)\])/g)].map((m) =>
    m[3] ? token(m[3]) : Number(m[2] ?? m[1]),
  );
}

const FLOATING_CARDS = [
  'src/components/privacy/CookieConsentBanner.tsx',
  'src/components/pwa/InstallBanner.tsx',
];

// Every overlay primitive a dialog or menu is built from.
const OVERLAYS = [
  'src/components/ui/dialog.tsx',
  'src/components/ui/alert-dialog.tsx',
  'src/components/ui/sheet.tsx',
  'src/components/ui/popover.tsx',
  'src/components/ui/select.tsx',
  'src/components/ui/dropdown-menu.tsx',
  'src/components/ui/tooltip.tsx',
  'src/components/ui/hover-card.tsx',
];

// Bottom-fixed controls the cards must still cover until consent is given.
const BELOW_CARDS = [
  'src/components/layout/MobileBottomNav.tsx',
  'src/components/safety/QuickExitFloating.tsx',
];

describe('bottom floating cards sit below every dialog, sheet and popover', () => {
  const card = token('z-floating-card');

  it.each(FLOATING_CARDS)('%s uses the floating-card layer', (path) => {
    expect(read(path)).toContain('z-[var(--z-floating-card)]');
    expect(read(path)).not.toContain('z-[var(--z-sticky)]');
  });

  it.each(OVERLAYS)('%s is above the floating cards', (path) => {
    const zs = layers(path);
    expect(zs.length, `${path} declares no z-index`).toBeGreaterThan(0);
    for (const z of zs) expect(z).toBeGreaterThan(card);
  });

  it.each(BELOW_CARDS)('%s stays below the floating cards', (path) => {
    const zs = layers(path);
    expect(zs.length, `${path} declares no z-index`).toBeGreaterThan(0);
    for (const z of zs) expect(z).toBeLessThan(card);
  });

  it('the active-trip bar sits under the cards and overlays, above the bottom controls', () => {
    const bar = layers('src/components/trips/TripContextBar.tsx');
    expect(bar).toEqual([token('z-floating-bar')]);
    expect(bar[0]).toBeLessThan(card);
    for (const path of BELOW_CARDS) {
      for (const z of layers(path)) expect(bar[0]).toBeGreaterThan(z);
    }
  });

  it('the search dialog uses the modal layer for its scrim and plate', () => {
    const search = read('src/components/search/UniversalSearchBar.tsx');
    const overlay = search.match(/<DialogPrimitive\.Overlay className="([^"]+)"/);
    const content = search.match(/<DialogPrimitive\.Content\s+className="([^"]+)"/);
    expect(overlay?.[1]).toContain('z-[var(--z-modal)]');
    expect(content?.[1]).toContain('z-[var(--z-modal)]');
    expect(token('z-modal')).toBeGreaterThan(card);
  });
});
