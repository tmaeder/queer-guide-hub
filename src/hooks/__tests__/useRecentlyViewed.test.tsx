import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { useRecentlyViewed } from '../useRecentlyViewed';
import {
  trackRecentlyViewed,
  clearRecentlyViewed,
  RECENTLY_VIEWED_EVENT,
  RECENTLY_VIEWED_STORAGE_KEY as KEY,
} from '@/lib/recentlyViewed';

const berlin = { type: 'city' as const, slug: 'berlin', title: 'Berlin', ts: 1 };
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useRecentlyViewed', () => {
  it('reads stored history on the first client render', () => {
    trackRecentlyViewed(berlin);
    const snapshots: string[][] = [];
    renderHook(() => {
      const items = useRecentlyViewed();
      snapshots.push(items.map((item) => item.slug));
      return items;
    });
    expect(snapshots).toEqual([['berlin']]);
  });

  it('shares same-tab tracking and clear updates while retaining unchanged snapshots', () => {
    const first = renderHook(() => useRecentlyViewed());
    const second = renderHook(() => useRecentlyViewed());
    act(() => trackRecentlyViewed(berlin));
    expect(first.result.current[0].slug).toBe('berlin');
    expect(second.result.current).toBe(first.result.current);
    const snapshot = first.result.current;
    act(() => trackRecentlyViewed(berlin));
    expect(first.result.current).toBe(snapshot);
    act(() => clearRecentlyViewed());
    expect(first.result.current).toEqual([]);
    expect(second.result.current).toEqual([]);
  });

  it('ignores 100 unrelated cross-tab storage events without rereading history', () => {
    trackRecentlyViewed(berlin);
    const { result } = renderHook(() => useRecentlyViewed());
    const snapshot = result.current;
    const read = vi.spyOn(Storage.prototype, 'getItem');
    act(() => {
      for (let i = 0; i < 100; i++)
        window.dispatchEvent(new StorageEvent('storage', { key: 'other-key' }));
    });
    expect(read).not.toHaveBeenCalled();
    expect(result.current).toBe(snapshot);
  });

  it('handles relevant cross-tab updates, removals, and clearing all storage', () => {
    const { result } = renderHook(() => useRecentlyViewed());
    act(() => {
      localStorage.setItem(KEY, JSON.stringify([berlin]));
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    });
    expect(result.current[0].slug).toBe('berlin');
    const snapshot = result.current;
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: KEY })));
    expect(result.current).toBe(snapshot);
    act(() => {
      localStorage.removeItem(KEY);
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    });
    expect(result.current).toEqual([]);
    act(() => trackRecentlyViewed(berlin));
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(result.current).toEqual([]);
  });

  it('shares both native listeners and cleans them up after the last consumer unmounts', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = renderHook(() => useRecentlyViewed());
    const second = renderHook(() => useRecentlyViewed());
    for (const type of ['storage', RECENTLY_VIEWED_EVENT])
      expect(add.mock.calls.filter(([t]) => t === type)).toHaveLength(1);
    first.unmount();
    expect(remove.mock.calls.filter(([t]) => t === 'storage')).toHaveLength(0);
    second.unmount();
    for (const type of ['storage', RECENTLY_VIEWED_EVENT])
      expect(remove.mock.calls.filter(([t]) => t === type)).toHaveLength(1);
    localStorage.setItem(KEY, JSON.stringify([berlin]));
    expect(renderHook(() => useRecentlyViewed()).result.current[0].slug).toBe('berlin');
  });

  it('is safe when access to storage is blocked', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const { result } = renderHook(() => useRecentlyViewed());
    expect(result.current).toEqual([]);
    expect(() => {
      trackRecentlyViewed(berlin);
      clearRecentlyViewed();
    }).not.toThrow();
  });

  it('uses an empty server snapshot without reading browser storage', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem');
    function Probe() {
      return <span>{useRecentlyViewed().length}</span>;
    }
    expect(renderToString(<Probe />)).toBe('<span>0</span>');
    expect(read).not.toHaveBeenCalled();
  });
});
