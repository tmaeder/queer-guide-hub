/**
 * Keep the shared Knowledge composition aligned with the public surface/ink
 * browser contracts. This source-level guard complements, not replaces, the
 * real route E2E checks and rendered Knowledge component tests.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Knowledge surface design contract', () => {
  it('uses all-corner radius on the split cover without changing Image card defaults', () => {
    const intro = source('src/components/knowledge/KnowledgeSectionIntro.tsx');
    const cover = intro.slice(
      intro.indexOf('export function KnowledgeCover'),
      intro.indexOf('export function KnowledgeSectionIntro'),
    );
    expect(cover).toContain('aspect="auto"');
    expect(cover).toContain('className="h-auto"');
    expect(cover).toContain('rounded="container"');
    const image = source('src/components/ui/Image.tsx');
    expect(image).toContain("rounded = 'top'");
    expect(image).toContain("container: 'rounded-container'");
    expect(image).toContain("top: 'rounded-t-container'");
    const css = source('src/index.css');
    const radius = Number(/--radius-container:\s*([\d.]+)rem;/.exec(css)?.[1]);
    expect(radius * 16).toBeGreaterThanOrEqual(8);
  });

  it('uses neutral semantic ink for Knowledge controls, preserving product swatches', () => {
    const header = source('src/components/knowledge/KnowledgeHeader.tsx');
    expect(header).toContain("'bg-foreground text-background'");
    expect(header).toContain("active ? 'text-background' : 'text-muted-foreground'");
    const index = source('src/pages/KnowledgeIndex.tsx');
    const places = source('src/pages/KnowledgePlaces.tsx');
    expect(places).toContain("variant={continent === (item.code || null) ? 'default' : 'soft'}");
    for (const code of [header, index, places]) {
      expect(code).not.toContain('bg-swatch-navy');
    }
    const css = source('src/index.css');
    const submit = /\.knowledge-section-search button\[type='submit'\]\s*\{([^}]+)\}/.exec(
      css,
    )?.[1];
    expect(submit).toContain('color: var(--knowledge-inverse, hsl(var(--background)))');
    expect(submit).toContain('background-color: var(--color-foreground)');
    expect(css).toContain('--color-swatch-navy: hsl(220 60% 25%)');
    const product = source('src/components/marketplace/ColorSwatchGrid.tsx');
    expect(product).toContain("navy: 'bg-swatch-navy'");
  });

  it('keeps black-on-white or white-on-black ink pairs in both Knowledge modes', () => {
    const css = source('src/index.css');
    const light =
      /main:has\(\.knowledge-header, #knowledge-sections, \.knowledge-destination\)\s*\{([\s\S]*?)\n\}/.exec(
        css,
      )?.[1];
    const dark =
      /\.dark main:has\(\.knowledge-header, #knowledge-sections, \.knowledge-destination\)\s*\{([\s\S]*?)\n\}/.exec(
        css,
      )?.[1];
    expect(light).toContain('--foreground: 0 0% 0%');
    expect(light).toContain('--knowledge-inverse: white');
    expect(light).toContain('--color-foreground: hsl(var(--foreground))');
    expect(dark).toContain('--foreground: 0 0% 100%');
    expect(dark).toContain('--knowledge-inverse: black');
  });
});
