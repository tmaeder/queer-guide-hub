/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StrictMode, useLayoutEffect } from 'react';
import { renderToString } from 'react-dom/server';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useOnlineStatus } from '../useOnlineStatus';

describe('useOnlineStatus', () => {
  let originalDescriptor: PropertyDescriptor | undefined;
  let online = true;

  beforeEach(() => {
    originalDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      get: () => online,
    });
    online = true;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (originalDescriptor) {
      Object.defineProperty(window.navigator, 'onLine', originalDescriptor);
    } else {
      Reflect.deleteProperty(window.navigator, 'onLine');
    }
  });

  it('initializes from navigator.onLine', () => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      get: () => false,
    });
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(false);
  });

  it('uses a stable online fallback during server rendering', () => {
    online = false;
    function Status() {
      return <span>{String(useOnlineStatus())}</span>;
    }
    expect(renderToString(<Status />)).toBe('<span>true</span>');
  });

  it('flips to false when an offline event fires', () => {
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(true);

    act(() => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);
  });

  it('flips to true when an online event fires', () => {
    online = false;
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(false);

    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);
  });

  it('shares listeners until the last consumer unmounts', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = renderHook(() => useOnlineStatus());
    const second = renderHook(() => useOnlineStatus());
    const third = renderHook(() => useOnlineStatus());
    const networkCalls = (calls: typeof add.mock.calls) =>
      calls.filter(([type]) => type === 'online' || type === 'offline');

    expect(networkCalls(add.mock.calls)).toHaveLength(2);
    first.unmount();
    expect(networkCalls(remove.mock.calls)).toHaveLength(0);

    act(() => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(second.result.current).toBe(false);
    expect(third.result.current).toBe(false);

    second.unmount();
    third.unmount();
    expect(networkCalls(remove.mock.calls)).toHaveLength(2);
  });

  it('catches changes between rendering and subscription', () => {
    const { result } = renderHook(() => {
      const status = useOnlineStatus();
      useLayoutEffect(() => {
        online = false;
        window.dispatchEvent(new Event('offline'));
      }, []);
      return status;
    });
    expect(result.current).toBe(false);
  });

  it('reads current status on remount without keeping stale listeners', () => {
    const first = renderHook(() => useOnlineStatus(), { wrapper: StrictMode });
    first.unmount();
    online = false;
    const second = renderHook(() => useOnlineStatus(), { wrapper: StrictMode });
    expect(second.result.current).toBe(false);
    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(second.result.current).toBe(true);
  });

  it('cleans up listeners on unmount', () => {
    const { unmount, result } = renderHook(() => useOnlineStatus());
    unmount();
    // After unmount, the state should not change in response to events.
    const before = result.current;
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(before);
  });
});
