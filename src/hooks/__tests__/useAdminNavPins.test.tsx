import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAdminNavPins } from '../useAdminNavPins';

const KEY = 'admin.nav.pins';
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useAdminNavPins', () => {
  it('loads valid strings on the first render and preserves their order', () => {
    localStorage.setItem(KEY, JSON.stringify(['venues', 3, null, 'events']));
    const renders: string[][] = [];
    const { result } = renderHook(() => {
      const value = useAdminNavPins();
      renders.push(value.pins);
      return value;
    });
    expect(renders).toEqual([['venues', 'events']]);
    expect(result.current.isPinned('venues')).toBe(true);
    expect(result.current.isPinned('missing')).toBe(false);
  });

  it.each(['invalid JSON', '{}'])('falls back to empty for %s', (raw) => {
    localStorage.setItem(KEY, raw);
    const { result } = renderHook(() => useAdminNavPins());
    expect(result.current.pins).toEqual([]);
  });

  it('shares consecutive toggles between sidebar and palette without stale writes', () => {
    const sidebar = renderHook(() => useAdminNavPins());
    const palette = renderHook(() => useAdminNavPins());
    const toggle = sidebar.result.current.togglePin;
    act(() => {
      toggle('venues');
      palette.result.current.togglePin('events');
    });
    expect(sidebar.result.current.pins).toEqual(['venues', 'events']);
    expect(palette.result.current.pins).toBe(sidebar.result.current.pins);
    expect(sidebar.result.current.togglePin).toBe(toggle);
    act(() => palette.result.current.togglePin('venues'));
    expect(sidebar.result.current.pins).toEqual(['events']);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['events']);
  });

  it('writes only once per toggle under StrictMode without cross-component render warnings', () => {
    const error = vi.spyOn(console, 'error');
    const sidebar = renderHook(() => useAdminNavPins(), { wrapper: StrictMode });
    const palette = renderHook(() => useAdminNavPins(), { wrapper: StrictMode });
    const write = vi.spyOn(Storage.prototype, 'setItem');
    act(() => sidebar.result.current.togglePin('venues'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(palette.result.current.pins).toEqual(['venues']);
    expect(error).not.toHaveBeenCalled();
  });

  it('filters unrelated storage events, retains unchanged snapshots, and responds to clear', () => {
    const { result } = renderHook(() => useAdminNavPins());
    act(() => result.current.togglePin('venues'));
    const snapshot = result.current.pins;
    const read = vi.spyOn(Storage.prototype, 'getItem');
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'other' })));
    expect(read).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: KEY })));
    expect(result.current.pins).toBe(snapshot);
    act(() => {
      localStorage.setItem(KEY, '["events"]');
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    });
    expect(result.current.pins).toEqual(['events']);
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(result.current.pins).toEqual([]);
  });

  it('shares one storage listener and releases it on final unmount, then reloads', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = renderHook(() => useAdminNavPins());
    const second = renderHook(() => useAdminNavPins());
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    first.unmount();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
    second.unmount();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    localStorage.setItem(KEY, '["events"]');
    expect(renderHook(() => useAdminNavPins()).result.current.pins).toEqual(['events']);
  });

  it('shares session changes even if the localStorage getter throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const sidebar = renderHook(() => useAdminNavPins());
    const palette = renderHook(() => useAdminNavPins());
    act(() => sidebar.result.current.togglePin('venues'));
    expect(palette.result.current.pins).toEqual(['venues']);
  });
});
