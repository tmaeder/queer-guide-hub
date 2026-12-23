import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Sheet, SheetContent } from '../sheet';

describe('top safe area (installed iOS app draws under the status bar)', () => {
  it.each(['left', 'right', 'top'] as const)('starts a %s sheet below the inset', (side) => {
    render(
      <Sheet open>
        <SheetContent side={side} aria-label="Filters" className="p-0">
          x
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByRole('dialog').className).toContain('top-[var(--safe-top)]');
  });

  it('counts the inset in the line that sticky page bars pin to', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/--safe-top: env\(safe-area-inset-top, 0px\);/);
    expect(css).toMatch(/--header-pinned-bottom: calc\(\s*var\(--safe-top\) \+/);
  });
});
