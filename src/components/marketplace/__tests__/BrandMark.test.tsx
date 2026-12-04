/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { fireEvent, render } from '@testing-library/react';

import { BrandMark } from '../BrandMark';

describe('BrandMark', () => {
  it('renders the monogram when there is no logo', () => {
    const { container, getByText } = render(<BrandMark name="Big Bud Press" logoUrl={null} />);
    expect(getByText('BB')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('keeps the monogram UNDER the logo, so a dead logo URL degrades to it', () => {
    // The whole point of layering rather than branching: no error handler, no
    // state, and a purged R2 object leaves the plate reading as a monogram
    // instead of as a broken image.
    const { container, getByText } = render(
      <BrandMark name="cherrykitten" logoUrl="https://img.queer.guide/logos/abc.png" />,
    );
    expect(getByText('C')).toBeTruthy();
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://img.queer.guide/logos/abc.png');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it('shows the monogram while the logo is still loading', () => {
    // Found on prod: lazy logos (Blush, Vedo) left an empty paper square until
    // they arrived, which reads as a broken mark rather than a pending one.
    const { getByText } = render(<BrandMark name="cherrykitten" logoUrl="https://x/l.png" />);
    expect(getByText('C').className).not.toContain('invisible');
  });

  it('hides the monogram once the logo has loaded — transparent PNGs show it through', () => {
    // Found on prod: cherrykitten's pink wordmark is transparent, and the ink
    // "C" underneath sat inside its counters.
    const { container, getByText } = render(
      <BrandMark name="cherrykitten" logoUrl="https://x/l.png" />,
    );
    fireEvent.load(container.querySelector('img')!);
    expect(getByText('C').className).toContain('invisible');
  });

  it('starts from the monogram again when the logo URL changes', () => {
    const { container, getByText, rerender } = render(
      <BrandMark name="cherrykitten" logoUrl="https://x/a.png" />,
    );
    fireEvent.load(container.querySelector('img')!);
    expect(getByText('C').className).toContain('invisible');
    rerender(<BrandMark name="cherrykitten" logoUrl="https://x/b.png" />);
    expect(getByText('C').className).not.toContain('invisible');
  });

  it('removes a failed logo and keeps the monogram', () => {
    // The monogram sitting underneath is not enough on its own: Chrome paints
    // its torn-page glyph over the plate for a broken image even with alt="".
    const { container, getByText } = render(
      <BrandMark name="cherrykitten" logoUrl="https://x/dead.png" />,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).not.toHaveAttribute('srcset');
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(getByText('C').className).not.toContain('invisible');
  });

  it('puts a white-on-transparent logo on an INK plate', () => {
    // Seven of the catalogue's eighty marks have no dark pixel at all and are
    // simply invisible on paper. The flag is measured from the mirrored bytes,
    // never guessed — an unmeasured logo stays on paper.
    const { container: paper } = render(<BrandMark name="TomboyX" logoUrl="https://x/l.png" />);
    expect(paper.firstElementChild?.className).toContain('bg-logo-plate');

    const { container: ink } = render(
      <BrandMark name="SUPAWEAR" logoUrl="https://x/white.png" onInk />,
    );
    expect(ink.firstElementChild?.className).toContain('bg-logo-plate-ink');
  });

  it('uses mode-INDEPENDENT plates, never theme tokens', () => {
    // Caught on prod, not in review: `bg-foreground` reads as "ink" and is ink
    // in light mode — but in dark mode --foreground IS paper, so the ink plate
    // rendered paper-on-paper and the white logo vanished again, in exactly the
    // mode the fix existed to survive. Both plates must be literals.
    const themeTokens = ['bg-foreground', 'bg-background', 'bg-card ', 'text-foreground'];
    for (const onInk of [true, false]) {
      const { container } = render(<BrandMark name="X" logoUrl="https://x/l.png" onInk={onInk} />);
      const cls = container.firstElementChild?.className ?? '';
      for (const t of themeTokens) expect(cls).not.toContain(t);
    }
  });

  it('never crops the logo — a brand mark is a fixed composition', () => {
    const { container } = render(<BrandMark name="TomboyX" logoUrl="https://x/l.png" />);
    const cls = container.querySelector('img')?.className ?? '';
    expect(cls).toContain('object-contain');
    expect(cls).not.toContain('object-cover');
  });

  it('lets the caller own the plate size and the monogram rank', () => {
    const { container, getByText } = render(
      <BrandMark
        name="Nasty Pig"
        logoUrl={null}
        className="h-20 w-20 rounded-container"
        monogramClassName="font-display text-headline"
      />,
    );
    expect(container.firstElementChild?.className).toContain('h-20');
    expect(getByText('NP').className).toContain('font-display');
  });
});
