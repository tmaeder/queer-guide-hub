/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { unsavedChangeLabels, useUnsavedChanges } from '../unsavedChanges';

describe('useUnsavedChanges', () => {
  it('lists a card only while it is dirty, and forgets it on unmount', () => {
    const { rerender, unmount } = renderHook(
      ({ dirty }: { dirty: boolean }) => useUnsavedChanges('travel', 'Travel', dirty),
      { initialProps: { dirty: false } },
    );
    expect(unsavedChangeLabels()).toEqual([]);
    rerender({ dirty: true });
    expect(unsavedChangeLabels()).toEqual(['Travel']);
    rerender({ dirty: false });
    expect(unsavedChangeLabels()).toEqual([]);
    rerender({ dirty: true });
    unmount();
    expect(unsavedChangeLabels()).toEqual([]);
  });

  it('warns the browser before reload or close while dirty', () => {
    const { unmount } = renderHook(() => useUnsavedChanges('body', 'Body', true));
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    unmount();
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});
