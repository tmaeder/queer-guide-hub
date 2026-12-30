/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { Image } from '../Image';

/**
 * jsdom never fetches images, so the element's load state is stubbed here.
 *
 * `src/test/setup.ts` patches `HTMLImageElement.prototype.src` to dispatch a
 * synthetic `load` on a 0ms timer (Radix Avatar needs it). That patch is
 * exactly the condition these tests must NOT have — the bug under test is what
 * happens when `onLoad` never fires — so `silenceSyntheticLoad` puts a plain
 * attribute-backed `src` accessor back for the duration of a test.
 */
const originalSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;

function silenceSyntheticLoad() {
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    set(value: string) {
      this.setAttribute('src', value);
    },
    get() {
      return this.getAttribute('src') ?? '';
    },
  });
}

/** Model the browser's view of the image: finished-and-decoded, or stalled. */
function stubLoadState({ complete, naturalWidth }: { complete: boolean; naturalWidth: number }) {
  Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    configurable: true,
    get: () => complete,
  });
  Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', {
    configurable: true,
    get: () => naturalWidth,
  });
}

const REAL = 'https://img.example.com/venue.jpg';

describe('Image', () => {
  it('keeps the entire photo visible without zoom and reserves padding for logos', () => {
    const { getByRole, rerender } = render(<Image src={REAL} alt="Poster" />);
    const photo = getByRole('img');
    expect(photo).toHaveClass('object-contain');
    expect(photo).not.toHaveClass('p-4');
    expect(photo.className).not.toMatch(/scale-/);
    rerender(<Image src={REAL} alt="Logo" fit="contain" />);
    expect(getByRole('img')).toHaveClass('object-contain', 'p-4');
  });

  it('extends only loaded, trusted photos and skips logos and third-party sources', () => {
    stubLoadState({ complete: true, naturalWidth: 800 });
    const src = 'https://img.queer.guide/landscape.jpg';
    const { container, rerender } = render(<Image backdrop src={src} alt="Town" priority />);
    const backdrop = () => container.querySelector<HTMLElement>('span[aria-hidden]');
    expect(backdrop()?.style.backgroundImage).toContain(src);
    expect(container.querySelector('img')).toHaveClass('object-contain');
    rerender(<Image backdrop src={src} fit="contain" alt="Logo" />);
    expect(backdrop()).toBeNull();
    rerender(<Image backdrop src={REAL} alt="External" />);
    expect(backdrop()).toBeNull();
    stubLoadState({ complete: false, naturalWidth: 0 });
    rerender(<Image backdrop src="https://img.queer.guide/next.jpg" alt="Next" />);
    expect(backdrop()).toBeNull();
  });

  it('never paints a prior trusted photo behind a pending new trusted source', () => {
    stubLoadState({ complete: true, naturalWidth: 800 });
    const first = 'https://img.queer.guide/first.jpg';
    const next = 'https://img.queer.guide/next.jpg';
    const { container, rerender } = render(<Image backdrop src={first} alt="First" priority />);
    const backdrop = () => container.querySelector<HTMLElement>('span[aria-hidden]');
    expect(backdrop()?.style.backgroundImage).toContain(first);

    stubLoadState({ complete: false, naturalWidth: 0 });
    rerender(<Image backdrop src={next} alt="Next" priority />);
    expect(backdrop()).toBeNull();

    const img = container.querySelector('img')!;
    Object.defineProperty(img, 'currentSrc', { configurable: true, value: first });
    fireEvent.load(img);
    expect(backdrop()).toBeNull();

    Object.defineProperty(img, 'currentSrc', { configurable: true, value: next });
    fireEvent.load(img);
    expect(backdrop()?.style.backgroundImage).toContain(next);
    expect(backdrop()?.style.backgroundImage).not.toContain(first);

    // Accept the actual responsive CDN candidate, whose resize options contain
    // commas, without accepting a URL from the previous request.
    const responsive = img.srcset.split(', ')[0].replace(/ \d+w$/, '');
    expect(responsive).toContain('/cdn-cgi/image/');
    Object.defineProperty(img, 'currentSrc', { configurable: true, value: responsive });
    fireEvent.load(img);
    expect(backdrop()?.style.backgroundImage).toContain(responsive);
  });

  it.each(['card', 'portrait', 'hero'] as const)(
    'uses the intrinsic ratio for %s photos',
    (aspect) => {
      const { getByRole, rerender } = render(<Image src={REAL} aspect={aspect} alt="Photo" />);
      const photo = getByRole('img');
      expect(photo).toHaveClass('h-auto', 'object-contain');
      expect(photo.parentElement).toHaveClass('bg-transparent');
      expect(photo.parentElement?.className).not.toMatch(/aspect-/);
      expect(photo.parentElement?.querySelector('span[aria-hidden]')).toBeNull();
      rerender(<Image src={REAL} aspect={aspect} alt="Photo" heightPx={120} />);
      expect(getByRole('img')).toHaveClass('h-full');
      expect(getByRole('img').parentElement).toHaveStyle({ height: '120px' });
    },
  );

  it('reserves auto sizing for fixed frames and keeps priority images eager', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container, rerender } = render(<Image src={REAL} alt="venue" sizes="40vw" />);
    const img = container.querySelector('img')!;
    expect(img).toHaveAttribute('sizes', '40vw');
    rerender(<Image src={REAL} alt="venue" sizes="40vw" aspect="square" />);
    expect(img).toHaveAttribute('sizes', 'auto, 40vw');
    expect(img.srcset).toContain('320w');
    rerender(<Image src={REAL} alt="venue" sizes="40vw" priority />);
    expect(img).toHaveAttribute('sizes', '40vw');
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img).toHaveAttribute('fetchpriority', 'high');
    expect(img).toHaveAttribute('decoding', 'async');
  });

  it('retries the raw source without reintroducing the failed mirror in a srcset', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(
      <Image optimizedUrl={REAL} thumbnailUrl="https://img.example.com/thumb.jpg" alt="venue" />,
    );
    const img = container.querySelector('img')!;
    fireEvent.error(img);
    expect(img).toHaveAttribute('src', REAL);
    expect(img).not.toHaveAttribute('srcset');
  });

  beforeEach(() => {
    vi.useFakeTimers();
    silenceSyntheticLoad();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(HTMLImageElement.prototype, 'src', originalSrc);
    Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalWidth');
  });

  it('keeps resized Wikimedia requests normal and omits cookies on the raw retry', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const wiki =
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/photo.jpg/1280px-photo.jpg';
    const { container } = render(<Image src={wiki} alt="Pride" priority />);
    const img = container.querySelector('img')!;
    expect(img.srcset).toContain('img.queer.guide');
    expect(img).not.toHaveAttribute('crossorigin');
    fireEvent.error(img);
    expect(img).not.toHaveAttribute('srcset');
    expect(img).toHaveAttribute('crossorigin', 'anonymous');
    expect(img).toHaveAttribute('src', wiki);
  });

  it('shows a cached image whose onLoad never fires, instead of covering it with the fallback', () => {
    // A cached image finishes during the same commit React uses to attach
    // onLoad, so the event is missed. Before the DOM sync this left the photo
    // at opacity 0 and then let the stall guard swap the fallback in over it.
    stubLoadState({ complete: true, naturalWidth: 800 });
    const { container } = render(
      <Image src={REAL} alt="venue" priority fallbackEntityType="venue" fallbackKey="v1" />,
    );
    const img = container.querySelector('img')!;

    expect(img).toHaveClass('loaded');

    act(() => {
      vi.advanceTimersByTime(9000);
    });

    expect(container.querySelector('img')!.getAttribute('src')).toBe(REAL);
  });

  it('still swaps in the fallback for a priority image that genuinely stalls', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(
      <Image src={REAL} alt="venue" priority fallbackEntityType="venue" fallbackKey="v1" />,
    );
    expect(container.querySelector('img')!.getAttribute('src')).toBe(REAL);
    // External host → the first attempt goes through the CF resizer srcset.
    expect(container.querySelector('img')!.getAttribute('srcset')).toContain('/cdn-cgi/image/');

    // First stall window blames the CF wrap: same source, raw, new 8s window.
    act(() => {
      vi.advanceTimersByTime(9000);
    });
    expect(container.querySelector('img')!.getAttribute('src')).toBe(REAL);
    expect(container.querySelector('img')!.getAttribute('srcset')).toBeNull();

    // Second stall window concedes to the texture.
    act(() => {
      vi.advanceTimersByTime(9000);
    });
    expect(container.querySelector('[data-fallback="station"]')).not.toBeNull();
  });

  it('does not force-fail a lazy image that is simply still off-screen', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(<Image src={REAL} alt="venue" fallbackKey="v1" />);

    act(() => {
      vi.advanceTimersByTime(60000);
    });

    expect(container.querySelector('img')!.getAttribute('src')).toBe(REAL);
  });

  it('marks loaded from the onLoad event when it does fire', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(<Image src={REAL} alt="venue" fallbackKey="v1" />);
    const img = container.querySelector('img')!;
    expect(img).not.toHaveClass('loaded');

    act(() => {
      img.dispatchEvent(new Event('load'));
    });

    expect(container.querySelector('img')!).toHaveClass('loaded');
  });

  it('keeps a visible photo visible while an optimized source replaces it', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container, rerender } = render(<Image imageUrl={REAL} alt="venue" />);
    fireEvent.load(container.querySelector('img')!);
    expect(container.querySelector('img')).toHaveClass('loaded');
    rerender(
      <Image imageUrl={REAL} optimizedUrl="https://img.example.com/optimized.jpg" alt="venue" />,
    );
    expect(container.querySelector('img')).toHaveClass('loaded');
  });

  it('reveals visible shop neighbours together once every photo is ready', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const { container } = render(
      <div className="image-reveal-group">
        <Image src={REAL} alt="front" />
        <Image src="https://img.example.com/back.jpg" alt="back" />
      </div>,
    );
    const photos = [...container.querySelectorAll('img')];
    fireEvent.load(photos[0]);
    expect(photos.every((photo) => !photo.classList.contains('loaded'))).toBe(true);
    fireEvent.load(photos[1]);
    expect(photos.every((photo) => photo.classList.contains('loaded'))).toBe(true);
  });

  it('bounds the group wait when another visible photo stalls', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const { container } = render(
      <div className="image-reveal-group">
        <Image src={REAL} alt="front" />
        <Image src="https://img.example.com/back.jpg" alt="back" />
      </div>,
    );
    const photos = [...container.querySelectorAll('img')];
    fireEvent.load(photos[0]);
    act(() => {
      vi.advanceTimersByTime(399);
    });
    expect(photos[0]).not.toHaveClass('loaded');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(photos[0]).toHaveClass('loaded');
    expect(photos[1]).not.toHaveClass('loaded');
  });

  it('waits for decoding before starting the reveal', async () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(<Image src={REAL} alt="venue" />);
    const image = container.querySelector('img')!;
    let decoded!: () => void;
    Object.defineProperty(image, 'decode', {
      value: () =>
        new Promise<void>((resolve) => {
          decoded = resolve;
        }),
    });
    fireEvent.load(image);
    expect(image).not.toHaveClass('loaded');
    await act(async () => {
      decoded();
    });
    expect(image).toHaveClass('loaded');
  });

  it('does not wait for thumbnails clipped outside their horizontal group', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const left = this.getAttribute('alt') === 'back' ? 200 : 0;
      return {
        top: 0,
        left,
        right: left + 100,
        bottom: 100,
        width: 100,
        height: 100,
        x: left,
        y: 0,
        toJSON: () => ({}),
      };
    });
    const { container } = render(
      <div className="image-reveal-group">
        <Image src={REAL} alt="front" />
        <Image src="https://img.example.com/back.jpg" alt="back" />
      </div>,
    );
    const photos = [...container.querySelectorAll('img')];
    fireEvent.load(photos[0]);
    expect(photos[0]).toHaveClass('loaded');
    expect(photos[1]).not.toHaveClass('loaded');
  });

  it('retries an errored CF-wrapped source raw before conceding to the fallback', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(<Image src={REAL} alt="venue" fallbackKey="v1" />);

    // First error sheds the CF srcset — the raw URL gets its own attempt.
    act(() => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')!.getAttribute('src')).toBe(REAL);
    expect(container.querySelector('img')!.getAttribute('srcset')).toBeNull();

    // Second error (raw also dead) reaches the texture.
    act(() => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('[data-fallback="station"]')).not.toBeNull();
  });

  it('collapseWhenMissing renders nothing with no source', () => {
    const { container } = render(<Image src={null} alt="" collapseWhenMissing />);
    expect(container.innerHTML).toBe('');
  });

  it('collapseWhenMissing removes the slot once every source failed', () => {
    stubLoadState({ complete: false, naturalWidth: 0 });
    const { container } = render(<Image src={REAL} alt="hero" collapseWhenMissing />);
    expect(container.querySelector('img')).not.toBeNull();
    for (let i = 0; i < 2; i++) {
      act(() => {
        container.querySelector('img')!.dispatchEvent(new Event('error'));
      });
    }
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[data-fallback]')).toBeNull();
  });

  describe('source ladder', () => {
    const MIRROR = 'https://img.example.com/mirror.webp';
    const THUMB = 'https://img.example.com/thumb/mirror.webp';
    const ORIGINAL = 'https://cdn.merchant.com/product.jpg';
    const fail = (c: HTMLElement) =>
      act(() => {
        c.querySelector('img')!.dispatchEvent(new Event('error'));
      });
    // Every rung on a CF-resizable host takes two errors: the first sheds the
    // CF srcset (raw retry of the SAME source), the second moves the ladder.
    const failRung = (c: HTMLElement) => {
      fail(c);
      fail(c);
    };

    it('walks optimized → thumbnail → original before conceding to the texture', () => {
      stubLoadState({ complete: false, naturalWidth: 0 });
      const { container } = render(
        <Image
          optimizedUrl={MIRROR}
          thumbnailUrl={THUMB}
          imageUrl={ORIGINAL}
          alt="listing"
          fallbackKey="m1"
        />,
      );
      const src = () => container.querySelector('img')!.getAttribute('src');

      expect(src()).toBe(MIRROR);
      failRung(container);
      expect(src()).toBe(THUMB);
      failRung(container);
      // The whole point: a dead mirror host must not cost us the merchant's image.
      expect(src()).toBe(ORIGINAL);
      failRung(container);
      expect(container.querySelector('[data-fallback="station"]')).not.toBeNull();
    });

    it('does not point the srcset at a source that already failed', () => {
      stubLoadState({ complete: false, naturalWidth: 0 });
      const { container } = render(
        <Image optimizedUrl={MIRROR} imageUrl={ORIGINAL} alt="listing" fallbackKey="m2" />,
      );

      failRung(container);

      const img = container.querySelector('img')!;
      expect(img.getAttribute('src')).toBe(ORIGINAL);
      expect(img.getAttribute('srcset') ?? '').not.toContain(MIRROR);
    });

    it('does not burn a rung when two sources are the same URL', () => {
      stubLoadState({ complete: false, naturalWidth: 0 });
      const { container } = render(
        <Image
          optimizedUrl={MIRROR}
          thumbnailUrl={MIRROR}
          imageUrl={ORIGINAL}
          alt="l"
          fallbackKey="m3"
        />,
      );

      failRung(container);

      expect(container.querySelector('img')!.getAttribute('src')).toBe(ORIGINAL);
    });
  });
});

describe('Image collapseWhenMissing', () => {
  it('removes the whole slot once every source has failed', () => {
    const { container } = render(
      <Image src="https://example.org/broken.jpg" alt="" collapseWhenMissing />,
    );
    // CF-wrapped retry first, then the raw source; keep failing until exhausted.
    for (let i = 0; i < 4 && container.querySelector('img'); i++) {
      fireEvent.error(container.querySelector('img')!);
    }
    expect(container.querySelector('img')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when there is no source', () => {
    const { container } = render(<Image src={null} alt="" collapseWhenMissing />);
    expect(container.firstChild).toBeNull();
  });

  it('still shows the station plate by default', () => {
    const { container } = render(<Image src={null} alt="" />);
    expect(container.firstChild).not.toBeNull();
  });
});
