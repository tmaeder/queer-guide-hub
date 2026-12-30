import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { useIsMobile } from '../use-mobile';
import { createMediaQueryMock } from '@/test/mediaQueryMock';

const QUERY = '(max-width: 767px)';
const originalWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')!;
let media: ReturnType<typeof createMediaQueryMock>;
function viewport(mobile: boolean) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: mobile ? 390 : 1024,
  });
  media.setMatches(QUERY, mobile);
}
beforeEach(() => {
  media = createMediaQueryMock();
  vi.spyOn(window, 'matchMedia').mockImplementation(media.matchMedia);
  viewport(false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'innerWidth', originalWidth);
});

describe('useIsMobile', () => {
  it('returns false for a desktop viewport', () => {
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);
  });

  it('reads a mobile viewport on the first client render', () => {
    viewport(true);
    const snapshots: boolean[] = [];
    renderHook(() => {
      const value = useIsMobile();
      snapshots.push(value);
      return value;
    });
    expect(snapshots[0]).toBe(true);
    expect(snapshots).toEqual([true]);
  });

  it('shares one native listener, updates remaining consumers, and cleans up on final unmount', () => {
    const first = renderHook(() => useIsMobile());
    const second = renderHook(() => useIsMobile());
    const third = renderHook(() => useIsMobile());
    expect(media.matchMedia).toHaveBeenCalledOnce();
    expect(media.listenerCount).toBe(1);
    first.unmount();
    expect(media.listenerCount).toBe(1);
    act(() => viewport(true));
    expect(second.result.current).toBe(true);
    expect(third.result.current).toBe(true);
    act(() => viewport(false));
    expect(second.result.current).toBe(false);
    second.unmount();
    expect(media.listenerCount).toBe(1);
    third.unmount();
    expect(media.listenerCount).toBe(0);
  });

  it('keeps the server snapshot desktop without reading the browser', () => {
    viewport(true);
    function Probe() {
      return <span>{useIsMobile() ? 'mobile' : 'desktop'}</span>;
    }
    expect(renderToString(<Probe />)).toBe('<span>desktop</span>');
    expect(media.matchMedia).not.toHaveBeenCalled();
  });
});
