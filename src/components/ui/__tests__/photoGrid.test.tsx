import { render, waitFor, fireEvent } from '@testing-library/react';
import { afterEach, it, vi, expect } from 'vitest';
import { fitPhotoStrip, packPhotoGrid } from '../photoGrid';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('reflows uneven cards after a photo loads and when results change', async () => {
  let resize = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resize = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Number(this.dataset.height ?? 0);
  });
  const cards = (extra: boolean) => (
    <div ref={packPhotoGrid} style={{ columnGap: '16px' }}>
      <article data-height="120" />
      <article data-height="345" />
      {extra && <article data-height="200" />}
    </div>
  );
  const { container, rerender } = render(cards(false));
  const grid = container.firstElementChild!;
  const spans = () => Array.from(grid.querySelectorAll('article'), (card) => card.style.gridRowEnd);
  expect(spans()).toEqual(['span 34', 'span 91']);
  grid.querySelector('article')!.dataset.height = '220';
  resize();
  await waitFor(() => expect(spans()[0]).toBe('span 59'));
  rerender(cards(true));
  await waitFor(() => expect(spans()[2]).toBe('span 54'));
});

it('gives a landscape product twice the width of a square in the same strip', () => {
  const { container } = render(
    <div onLoadCapture={fitPhotoStrip}>
      <div>
        <img alt="" />
      </div>
      <img alt="" />
    </div>,
  );
  container.querySelectorAll('img').forEach((img, i) => {
    Object.defineProperties(img, {
      naturalWidth: { value: i ? 400 : 800 },
      naturalHeight: { value: 400 },
    });
    fireEvent.load(img);
  });
  expect(
    Array.from(
      container.firstElementChild!.children,
      (child) => (child as HTMLElement).style.flexGrow,
    ),
  ).toEqual(['2', '1']);
});

it('balances poster widths and restores the responsive grid on cleanup', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const grid = document.createElement('div');
  grid.className = 'gallery';
  const css = document.createElement('style');
  css.textContent = '.gallery{display:grid;grid-template-columns:200px 200px;column-gap:16px}';
  document.head.append(css);
  document.body.append(grid);
  Object.defineProperty(grid, 'clientWidth', { value: 416 });
  const cards = [250, 150].map((height) => {
    const card = document.createElement('article');
    const image = document.createElement('img');
    Object.defineProperty(image, 'clientHeight', { value: height });
    Object.defineProperties(card, {
      offsetWidth: { value: 200 },
      offsetHeight: { value: height + 80 },
    });
    card.append(image);
    grid.append(card);
    return card;
  });
  try {
    const release = packPhotoGrid(grid);
    expect(cards.map((card) => card.style.gridColumnStart)).toEqual(['1', '2']);
    expect(
      Array.from(grid.style.gridTemplateColumns.matchAll(/([\d.]+)fr/g), (match) =>
        Number(match[1]),
      ),
    ).toEqual([160, 250]);
    release?.();
    expect(grid.style.gridTemplateColumns).toBe('');
    expect(cards[0].style.gridColumnStart).toBe('');
  } finally {
    grid.remove();
    css.remove();
  }
});
