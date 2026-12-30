/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { useSavedSearches } from '../useSavedSearches';

const KEY = 'qg.marketplace.savedSearches';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useSavedSearches', () => {
  it('starts empty when no localStorage entry', () => {
    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches).toEqual([]);
  });

  it('hydrates from localStorage, dropping malformed entries', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([
        { id: 'a', name: 'Berlin pride', query: '?tab=events', createdAt: 1 },
        { id: 'b', name: 'no query' }, // dropped — missing query
        { name: 'no id', query: '?x' }, // dropped — missing id
      ]),
    );

    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches.map((s) => s.id)).toEqual(['a']);
  });

  it('treats non-array JSON as empty', () => {
    localStorage.setItem(KEY, JSON.stringify({ id: 'a' }));
    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches).toEqual([]);
  });

  it('falls back to [] on bad JSON', () => {
    localStorage.setItem(KEY, '{not-json}');
    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches).toEqual([]);
  });

  it('save prepends a new entry and persists', () => {
    const { result } = renderHook(() => useSavedSearches());

    let created!: { id: string; name: string; query: string };
    act(() => {
      created = result.current.save('Madrid orgullo', '?tab=events&city=madrid');
    });

    expect(result.current.searches[0].id).toBe(created.id);
    expect(result.current.searches[0].name).toBe('Madrid orgullo');
    expect(result.current.searches[0].query).toBe('?tab=events&city=madrid');

    const stored = JSON.parse(localStorage.getItem(KEY)!) as Array<{ id: string }>;
    expect(stored[0].id).toBe(created.id);
  });

  it("save replaces an empty name with 'Untitled'", () => {
    const { result } = renderHook(() => useSavedSearches());
    act(() => {
      result.current.save('   ', '?x=1');
    });
    expect(result.current.searches[0].name).toBe('Untitled');
  });

  it('caps stored searches at 20 (newest first)', () => {
    const { result } = renderHook(() => useSavedSearches());
    act(() => {
      for (let i = 0; i < 25; i++) result.current.save(`s${i}`, `?n=${i}`);
    });
    expect(result.current.searches).toHaveLength(20);
    expect(result.current.searches[0].name).toBe('s24'); // newest first
  });

  it('remove drops by id and re-persists', () => {
    const { result } = renderHook(() => useSavedSearches());
    let firstId!: string;
    act(() => {
      const a = result.current.save('a', '?a');
      result.current.save('b', '?b');
      firstId = a.id;
    });

    act(() => result.current.remove(firstId));

    expect(result.current.searches.find((s) => s.id === firstId)).toBeUndefined();
    const stored = JSON.parse(localStorage.getItem(KEY)!) as Array<{ id: string }>;
    expect(stored.find((s) => s.id === firstId)).toBeUndefined();
  });

  it('refreshes on cross-tab storage events', () => {
    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches).toEqual([]);

    act(() => {
      localStorage.setItem(
        KEY,
        JSON.stringify([{ id: 'x', name: 'from other tab', query: '?z', createdAt: 1 }]),
      );
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    });

    expect(result.current.searches[0].id).toBe('x');
  });
});

describe('saved search sharing and lifecycle', () => {
  it('exposes the stored searches on the first client render', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([{ id: 'first', name: 'Stored', query: '?q=1', createdAt: 1 }]),
    );
    const renders: string[][] = [];
    renderHook(() => {
      const state = useSavedSearches();
      renders.push(state.searches.map((s) => s.id));
      return state;
    });
    expect(renders).toEqual([['first']]);
  });

  it('shares saves and removes between consumers, including consecutive actions', () => {
    const first = renderHook(() => useSavedSearches());
    const second = renderHook(() => useSavedSearches());
    let id = '';
    act(() => {
      id = first.result.current.save('One', '?one').id;
      second.result.current.save('Two', '?two');
    });
    expect(first.result.current.searches.map((s) => s.name)).toEqual(['Two', 'One']);
    expect(second.result.current.searches).toBe(first.result.current.searches);
    act(() => second.result.current.remove(id));
    expect(first.result.current.searches.map((s) => s.name)).toEqual(['Two']);
  });

  it('writes once per action in StrictMode and skips removing a missing id', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(() => useSavedSearches(), { wrapper: StrictMode });
    let id = '';
    act(() => {
      id = result.current.save('One', '?one').id;
    });
    expect(write).toHaveBeenCalledTimes(1);
    act(() => result.current.remove('missing'));
    expect(write).toHaveBeenCalledTimes(1);
    act(() => result.current.remove(id));
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('responds to cross-tab clear and ignores unrelated or unchanged storage events', () => {
    const { result } = renderHook(() => useSavedSearches());
    act(() => {
      result.current.save('One', '?one');
    });
    const snapshot = result.current.searches;
    const read = vi.spyOn(Storage.prototype, 'getItem');
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'another-key' })));
    expect(read).not.toHaveBeenCalled();
    expect(result.current.searches).toBe(snapshot);
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: KEY })));
    expect(result.current.searches).toBe(snapshot);
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(result.current.searches).toEqual([]);
  });

  it('shares one native storage listener until the last consumer unmounts', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = renderHook(() => useSavedSearches());
    const second = renderHook(() => useSavedSearches());
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    first.unmount();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
    second.unmount();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
  });

  it('keeps all mounted consumers in sync if persistence fails', () => {
    const first = renderHook(() => useSavedSearches());
    const second = renderHook(() => useSavedSearches());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    act(() => {
      first.result.current.save('One', '?one');
    });
    expect(first.result.current.searches[0].name).toBe('One');
    expect(second.result.current.searches).toBe(first.result.current.searches);
  });

  it('reloads storage after the last consumer has unmounted', () => {
    const first = renderHook(() => useSavedSearches());
    act(() => {
      first.result.current.save('One', '?one');
    });
    first.unmount();
    localStorage.clear();
    const second = renderHook(() => useSavedSearches());
    expect(second.result.current.searches).toEqual([]);
  });

  it('drops malformed entries independently and caps oversized stored arrays', () => {
    const valid = Array.from({ length: 25 }, (_, i) => ({
      id: String(i),
      name: 'Valid',
      query: '?q',
      createdAt: i,
    }));
    localStorage.setItem(
      KEY,
      JSON.stringify([
        null,
        { id: 1, name: 'Bad', query: '?q' },
        { id: 'bad', name: {}, query: '?q' },
        ...valid,
      ]),
    );
    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches).toHaveLength(20);
    expect(result.current.searches[0].id).toBe('0');
  });
});

describe('saved searches without browser storage', () => {
  it('keeps the session usable when accessing localStorage throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const { result } = renderHook(() => useSavedSearches());
    expect(result.current.searches).toEqual([]);
    act(() => {
      result.current.save('One', '?one');
    });
    expect(result.current.searches[0].name).toBe('One');
  });

  it('uses an empty server snapshot without reading browser storage', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem');
    function Probe() {
      return <span>{useSavedSearches().searches.length}</span>;
    }
    expect(renderToString(<Probe />)).toBe('<span>0</span>');
    expect(read).not.toHaveBeenCalled();
  });
});
