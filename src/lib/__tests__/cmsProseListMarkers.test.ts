import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Tailwind's preflight removes list markers from every <ul>/<ol>. CMS and
// glossary prose must put them back, or lists render indented with no bullet.
describe('CMS prose list markers', () => {
  const css = readFileSync('src/index.css', 'utf8');

  it('restores bullets and numbers inside .qg-cms-body', () => {
    expect(css).toMatch(/\.qg-cms-body ul \{\s*list-style-type: disc;/);
    expect(css).toMatch(/\.qg-cms-body ol \{\s*list-style-type: decimal;/);
  });
});
