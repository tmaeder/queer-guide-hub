/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Highlight } from '../Highlight';
import { radiusForZoom, stripHighlight } from '@/lib/searchHighlight';

describe('Highlight', () => {
  it('turns Typesense markers into <mark> and keeps the rest as text', () => {
    const { container } = render(
      <Highlight text={'Gay \u0001sauna\u0002 in \u0001Berlin\u0002'} />,
    );
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'sauna',
      'Berlin',
    ]);
    expect(container.textContent).toBe('Gay sauna in Berlin');
  });

  it('never interprets document text as markup', () => {
    const { container } = render(<Highlight text={'\u0001<img src=x onerror=alert(1)>\u0002'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('mark')?.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('falls back to plain text when there is no highlight', () => {
    const { container } = render(<Highlight text={undefined} fallback="Berghain" />);
    expect(container.textContent).toBe('Berghain');
    expect(container.querySelector('mark')).toBeNull();
  });

  it('survives an unterminated marker', () => {
    const { container } = render(<Highlight text={'a \u0001b'} />);
    expect(container.querySelector('mark')?.textContent).toBe('b');
  });
});

describe('search helpers', () => {
  it('strips markers for accessible names', () => {
    expect(stripHighlight('\u0001Pride\u0002 Night')).toBe('Pride Night');
  });

  it('sizes "search this area" from the zoom, clamped', () => {
    expect(radiusForZoom(52.5, 12)).toBeGreaterThanOrEqual(1);
    expect(radiusForZoom(52.5, 12)).toBeLessThan(15);
    expect(radiusForZoom(52.5, 8)).toBeGreaterThan(radiusForZoom(52.5, 12));
    expect(radiusForZoom(0, 1)).toBe(500);
    expect(radiusForZoom(52.5, 22)).toBe(1);
  });
});
