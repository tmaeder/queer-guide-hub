import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { KnowledgeBento } from '../KnowledgeBento';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('repacks resized and newly loaded cards, then restores document flow on phones', async () => {
  let resize = () => {};
  let breakpointChanged = () => {};
  const media = {
    matches: true,
    addEventListener: (_: string, listener: () => void) => {
      breakpointChanged = listener;
    },
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal('matchMedia', () => media);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return { height: Number(this.dataset.testHeight) || 0 } as DOMRect;
  });
  const { container, rerender } = render(
    <KnowledgeBento>
      <section data-testid="article" data-test-height="100">
        Article
      </section>
    </KnowledgeBento>,
  );
  const article = screen.getByTestId('article');
  await waitFor(() => expect(article.style.gridRowEnd).toBe('span 100'));
  article.dataset.testHeight = '240';
  act(() => resize());
  await waitFor(() => expect(article.style.gridRowEnd).toBe('span 240'));
  rerender(
    <KnowledgeBento>
      <section data-testid="article" data-test-height="240">
        Article
      </section>
      <section data-testid="source" data-test-height="60">
        Loaded sources
      </section>
    </KnowledgeBento>,
  );
  await waitFor(() => expect(screen.getByTestId('source').style.gridRowEnd).toBe('span 60'));
  media.matches = false;
  act(() => breakpointChanged());
  await waitFor(() => expect(container.firstElementChild).not.toHaveAttribute('data-packed'));
  expect(article.style.gridRowEnd).toBe('');
  expect(container.textContent).toBe('ArticleLoaded sources');
});

it('keeps short cards at intrinsic height even beside taller cards', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const bounds = this.dataset.testBox?.split(',').map(Number) ?? [0, 0, 316, 276];
    const [left, top, width, height] = bounds;
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
  const { container } = render(
    <KnowledgeBento>
      <section data-test-box="0,0,200,200">Article</section>
      <section data-testid="short" data-test-box="216,0,100,80" style={{ minHeight: 44 }}>
        Sources
      </section>
      <section data-test-box="0,216,316,60">Full-width collection</section>
    </KnowledgeBento>,
  );
  (container.firstElementChild as HTMLElement).style.columnGap = '16px';
  await waitFor(() => expect(screen.getByTestId('short').style.gridRowEnd).toBe('span 96'));
  expect(screen.getByTestId('short').style.minHeight).toBe('44px');
  expect(screen.getByTestId('short').style.height).toBe('');
});
