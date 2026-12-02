/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { ExternalImg } from '../ExternalImg';

const RAW = 'https://images.pexels.com/photos/1/pexels-photo-1.jpeg?h=650&w=940';
const FALLBACK = '/images/fallback/texture.webp';

const fail = (c: HTMLElement) =>
  act(() => {
    c.querySelector('img')!.dispatchEvent(new Event('error'));
  });

describe('ExternalImg', () => {
  it('serves the CF-resized copy first, then raw, then the fallback', () => {
    const { container } = render(
      <ExternalImg src={RAW} cfWidth={500} fallbackSrc={FALLBACK} alt="" />,
    );
    const src = () => container.querySelector('img')!.getAttribute('src')!;

    expect(src()).toContain('img.queer.guide/cdn-cgi/image/');
    expect(src()).toContain('width=500');

    fail(container);
    expect(src()).toBe(RAW);

    fail(container);
    expect(src()).toBe(FALLBACK);

    // The fallback stage has no onError — a broken texture cannot loop.
    fail(container);
    expect(src()).toBe(FALLBACK);
  });

  it('renders the fallback directly when src is missing', () => {
    const { container } = render(
      <ExternalImg src={null} cfWidth={500} fallbackSrc={FALLBACK} alt="" />,
    );
    expect(container.querySelector('img')!.getAttribute('src')).toBe(FALLBACK);
  });

  it('resizes merchant-CDN images from their R2 copy, never the merchant host', () => {
    const shopify = 'https://cdn.shopify.com/s/files/1/2/product.webp';
    const { container } = render(
      <ExternalImg src={shopify} cfWidth={500} fallbackSrc={FALLBACK} alt="" />,
    );
    const src = container.querySelector('img')!.getAttribute('src')!;
    expect(src).toMatch(
      /^https:\/\/img\.queer\.guide\/cdn-cgi\/image\/[^/]+\/https:\/\/img\.queer\.guide\/r\//,
    );
    expect(src).not.toContain('shopify');
  });

  it('skips the CF stage for non-resizable sources', () => {
    const direct = 'https://maps.gstatic.com/tile.png';
    const { container } = render(
      <ExternalImg src={direct} cfWidth={500} fallbackSrc={FALLBACK} alt="" />,
    );
    const src = () => container.querySelector('img')!.getAttribute('src')!;

    expect(src()).toBe(direct);
    fail(container);
    expect(src()).toBe(FALLBACK);
  });
});

describe('ExternalImg without a fallback', () => {
  it('collapses (renders nothing) after the CF and raw fetches fail', () => {
    const { container } = render(<ExternalImg src={RAW} cfWidth={500} alt="" />);
    fail(container);
    fail(container);
    expect(container.querySelector('img')).toBeNull();
  });

  it('renders nothing when src is missing', () => {
    const { container } = render(<ExternalImg src={null} cfWidth={500} alt="" />);
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('ExternalImg loading', () => {
  it('selects a responsive width and uses measured size only for lazy images', () => {
    const { container, rerender } = render(
      <ExternalImg src={RAW} cfWidth={1200} sizes="50vw" alt="" />,
    );
    const img = container.querySelector('img')!;
    expect(img.getAttribute('srcset')).toContain('320w');
    expect(img).toHaveAttribute('sizes', 'auto, 50vw');
    rerender(<ExternalImg src={RAW} cfWidth={1200} sizes="50vw" loading="eager" alt="" />);
    expect(img).toHaveAttribute('sizes', '50vw');
    fail(container);
    expect(img).not.toHaveAttribute('srcset');
    expect(img).not.toHaveAttribute('sizes');
  });

  it('fades completed photos and resets visibility when the source changes', () => {
    const { container, rerender } = render(<ExternalImg src={RAW} cfWidth={500} alt="" />);
    const img = container.querySelector('img')!;
    expect(img).not.toHaveClass('loaded');
    act(() => {
      img.dispatchEvent(new Event('load'));
    });
    expect(img).toHaveClass('loaded');
    rerender(<ExternalImg src="https://img.queer.guide/other.webp" cfWidth={500} alt="" />);
    expect(img).not.toHaveClass('loaded');
  });

  it('reveals a cached photo even when its load event was missed', () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    const naturalWidth = vi
      .spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get')
      .mockReturnValue(500);
    try {
      const { container } = render(<ExternalImg src={RAW} cfWidth={500} alt="" />);
      expect(container.querySelector('img')).toHaveClass('loaded');
    } finally {
      complete.mockRestore();
      naturalWidth.mockRestore();
    }
  });

  it('reports failure only after the original also fails', () => {
    const onError = vi.fn();
    const { container } = render(<ExternalImg src={RAW} cfWidth={500} alt="" onError={onError} />);
    fail(container);
    expect(onError).not.toHaveBeenCalled();
    fail(container);
    expect(onError).toHaveBeenCalledOnce();
  });
});
