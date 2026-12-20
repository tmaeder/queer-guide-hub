/**
 * The webfont stacks carry metric-matched local fallbacks ('Anton Fallback',
 * 'DM Sans Fallback'), so the swap from the local font to the webfont does
 * not re-wrap text. Without them the prerendered intro on /venues took an
 * extra heading line in the fallback and moved the page by 53px when the
 * fonts arrived (CLS 0.06 in PageSpeed); with them it measured 0.
 *
 * These checks keep the wiring in place: each fallback face exists with its
 * metric overrides, each stack names its fallback straight after the
 * webfont, and the branding override stack (used when an admin uploads a
 * custom font) keeps the same order.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { brandStyleTag } from '../../../functions/_lib/branding';

const css = readFileSync(resolve(__dirname, '../../index.css'), 'utf8');

function faces(family: string): string[] {
  const re = /@font-face\s*\{([^}]*)\}/g;
  const out: string[] = [];
  for (const m of css.matchAll(re)) {
    if (m[1].includes(`font-family: '${family}'`)) out.push(m[1]);
  }
  return out;
}

function stack(cssVar: string): string[] {
  const m = css.match(new RegExp(`${cssVar}:\\s*([^;]+);`));
  if (!m) throw new Error(`${cssVar} not found`);
  return m[1].split(',').map((f) => f.trim().replace(/^'|'$/g, ''));
}

describe('metric-matched font fallbacks', () => {
  it.each([
    ['Anton Fallback', 1],
    ['DM Sans Fallback', 2],
  ])('%s declares local sources and metric overrides', (family, count) => {
    const found = faces(family);
    expect(found).toHaveLength(count);
    for (const body of found) {
      expect(body).toMatch(/src:[^;]*local\('Arial/);
      expect(body).toMatch(/size-adjust:\s*\d+(\.\d+)?%/);
      expect(body).toMatch(/ascent-override:\s*\d+(\.\d+)?%/);
      expect(body).toMatch(/descent-override:\s*\d+(\.\d+)?%/);
      expect(body).toMatch(/line-gap-override:\s*0%/);
      // A fallback must not load anything over the network.
      expect(body).not.toMatch(/url\(/);
    }
  });

  it('each stack names its fallback straight after the webfont', () => {
    expect(stack('--font-sans').slice(0, 2)).toEqual(['DM Sans', 'DM Sans Fallback']);
    expect(stack('--font-display').slice(0, 2)).toEqual(['Anton', 'Anton Fallback']);
  });

  it('the branding override stacks keep the stock order behind a custom font', () => {
    const tag = brandStyleTag({
      fonts: {
        display: { family: 'Custom Display', files: [{ url: '/fonts/x.woff2', weight: '400' }] },
        sans: { family: 'Custom Sans', files: [{ url: '/fonts/y.woff2', weight: '400' }] },
      },
    } as Parameters<typeof brandStyleTag>[0]);
    expect(tag).toContain(
      `--font-display:'Custom Display',${stack('--font-display')
        .map((f) => (/\s/.test(f) || /^[A-Z]/.test(f) ? `'${f}'` : f))
        .join(', ')}`,
    );
    expect(tag).toContain(`--font-sans:'Custom Sans','DM Sans', 'DM Sans Fallback'`);
  });
});
