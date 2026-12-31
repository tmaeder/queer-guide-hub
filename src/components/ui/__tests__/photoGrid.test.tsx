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
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(416);
  const cards = (extra: boolean) => (
    <>
      <style>{'.test-board {grid-template-columns:200px 200px;column-gap:16px}'}</style>
      <div ref={packPhotoGrid} className="test-board">
        <article data-height="120" />
        <article data-height="345" />
        {extra && <article data-height="200" />}
      </div>
    </>
  );
  const { container, rerender } = render(cards(false));
  const grid = container.querySelector('.test-board')!;
  const spans = () => Array.from(grid.querySelectorAll('article'), (card) => card.style.gridRowEnd);
  expect(spans()).toEqual(['span 345', 'span 345']);
  grid.querySelector('article')!.dataset.height = '400';
  resize();
  await waitFor(() => expect(spans()).toEqual(['span 400', 'span 400']));
  rerender(cards(true));
  await waitFor(() => expect(spans()).toEqual(['span 561', 'span 361', 'span 200']));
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
      offsetHeight: {
        get: () => {
          const widths = Array.from(grid.style.gridTemplateColumns.matchAll(/([\d.]+)fr/g), (m) =>
            Number(m[1]),
          );
          const index = Number(card.style.gridColumnStart) - 1;
          return 80 + Math.round((height * (widths[index] ?? 200)) / 200);
        },
      },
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
    expect(cards.map((card) => card.style.gridRowEnd)).toEqual(['span 280', 'span 280']);
    release?.();
    expect(cards[0].style.getPropertyValue('--photo-end-gap')).toBe('');
    expect(grid.style.gridTemplateColumns).toBe('');
    expect(cards[0].style.gridColumnStart).toBe('');
  } finally {
    grid.remove();
    css.remove();
  }
});

it('fills a short result set and clears the single-card layout on cleanup', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const grid = document.createElement('div');
  const card = document.createElement('article');
  Object.defineProperty(card, 'offsetWidth', { value: 240 });
  grid.append(card);
  const release = packPhotoGrid(grid);
  expect(grid).toHaveAttribute('data-single-photo');
  expect(grid).not.toHaveAttribute('data-photo-grid');
  release?.();
  expect(grid).not.toHaveAttribute('data-single-photo');
});

it('fits a fifth compact result when the container has room for it', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const grid = document.createElement('div');
  grid.setAttribute('data-flexible-columns', '');
  grid.style.columnGap = '16px';
  const css = document.createElement('style');
  css.textContent =
    '[data-flexible-columns]{display:grid;grid-template-columns:220px 220px 220px 220px}';
  document.head.append(css);
  document.body.append(grid);
  Object.defineProperty(grid, 'clientWidth', { value: 928 });
  for (let i = 0; i < 5; i++) {
    const card = document.createElement('article');
    Object.defineProperties(card, { offsetWidth: { value: 220 }, offsetHeight: { value: 180 } });
    grid.append(card);
  }
  const release = packPhotoGrid(grid);
  try {
    expect(grid.lastElementChild).toHaveStyle({ gridColumnStart: '5' });
  } finally {
    release?.();
    grid.remove();
    css.remove();
  }
});
