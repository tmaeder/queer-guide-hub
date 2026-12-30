import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useReducedMotion } from '../useReducedMotion';
import { createMediaQueryMock } from '@/test/mediaQueryMock';

const QUERY = '(prefers-reduced-motion: reduce)';
let media: ReturnType<typeof createMediaQueryMock>;
beforeEach(() => {
  media = createMediaQueryMock();
  vi.spyOn(window, 'matchMedia').mockImplementation(media.matchMedia);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useReducedMotion', () => {
  it.each([false, true])('reads the initial preference: %s', (matches) => {
    media.setMatches(QUERY, matches);
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(matches);
  });

  it('shares one observer and updates every active consumer when the preference changes', () => {
    const first = renderHook(() => useReducedMotion());
    const second = renderHook(() => useReducedMotion());
    const third = renderHook(() => useReducedMotion());
    expect(media.matchMedia).toHaveBeenCalledOnce();
    expect(media.listenerCount).toBe(1);
    first.unmount();
    act(() => media.setMatches(QUERY, true));
    expect(second.result.current).toBe(true);
    expect(third.result.current).toBe(true);
    expect(media.matchMedia).toHaveBeenCalledOnce();
    second.unmount();
    expect(media.listenerCount).toBe(1);
    third.unmount();
    expect(media.listenerCount).toBe(0);
  });
});
