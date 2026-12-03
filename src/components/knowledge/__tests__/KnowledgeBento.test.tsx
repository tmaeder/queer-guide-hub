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
