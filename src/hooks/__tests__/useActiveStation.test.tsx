import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useActiveStation } from '../useActiveStation';

it('tracks the closest crossed heading when masonry differs from DOM order', () => {
  window.history.replaceState(null, '', '/');
  const article = document.createElement('h2');
  const support = document.createElement('h2');
  article.id = 'article-section';
  support.id = 'support-section';
  document.body.append(article, support);
  const bounds = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return { top: this.id === article.id ? 100 : -300 } as DOMRect;
    });
  try {
    const { result, unmount } = renderHook(() =>
      useActiveStation([
        { id: article.id, title: 'Article' },
        { id: support.id, title: 'Support' },
      ]),
    );
    expect(result.current.activeId).toBe(article.id);
    unmount();
  } finally {
    bounds.mockRestore();
    article.remove();
    support.remove();
  }
});
