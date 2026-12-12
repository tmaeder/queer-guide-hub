import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Wordmark } from '@/components/brand/Wordmark';

describe('brand', () => {
  it('Wordmark reads queer.guide', () => {
    // The text is split around the ring, so match the whole element's text.
    render(<Wordmark />);
    expect(
      screen.getByText(
        (_, el) => el?.textContent === 'queer.guide' && el.tagName === 'SPAN' && !!el.className,
      ),
    ).toBeInTheDocument();
  });

  it('Wordmark is lowercase, with the dot, and the type takes no colour', () => {
    // Brand Guidelines §03, "One case": always lowercase, always with the dot.
    // The dot is drawn as a station ring, so the text keeps a hidden "." and
    // still reads "queer.guide" to copy, search and screen readers.
    const { container } = render(<Wordmark />);
    const el = container.firstElementChild!;
    expect(el.textContent).toBe('queer.guide');
    expect(el.className).toContain('lowercase');
    expect(el.className).not.toMatch(/text-track-|text-\[#/);
  });

  it('the mark and the ring are decorative', () => {
    const { container } = render(<Wordmark />);
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    svgs.forEach((svg) => expect(svg.getAttribute('aria-hidden')).toBe('true'));
  });
});
