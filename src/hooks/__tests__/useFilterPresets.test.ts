import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StrictMode } from 'react';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useFilterPresets } from '../useFilterPresets';

describe('useFilterPresets', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(
      'test-uuid-1' as `${string}-${string}-${string}-${string}-${string}`,
    );
  });

  it('should start with empty presets', () => {
    const { result } = renderHook(() => useFilterPresets('test-table'));
    expect(result.current.presets).toEqual([]);
  });

  it('should load presets from localStorage', () => {
    localStorage.setItem(
      'admin-table-presets:venues',
      JSON.stringify([{ id: '1', name: 'P1', filters: {}, search: '', sorting: null }]),
    );
    const { result } = renderHook(() => useFilterPresets('venues'));
    expect(result.current.presets).toHaveLength(1);
  });

  it('should save a preset', () => {
    const { result } = renderHook(() => useFilterPresets('test'));
    act(() => {
      result.current.save('My Filter', { filters: {}, debouncedSearch: 'foo', sorting: null });
    });
    expect(result.current.presets).toHaveLength(1);
    expect(result.current.presets[0].name).toBe('My Filter');
    expect(result.current.presets[0].search).toBe('foo');
  });

  it('should persist to localStorage', () => {
    const { result } = renderHook(() => useFilterPresets('persist'));
    act(() => {
      result.current.save('Test', { filters: {}, debouncedSearch: '', sorting: null });
    });
    const stored = JSON.parse(localStorage.getItem('admin-table-presets:persist')!);
    expect(stored).toHaveLength(1);
  });

  it('should remove a preset', () => {
    const { result } = renderHook(() => useFilterPresets('rm'));
    act(() => {
      result.current.save('A', { filters: {}, debouncedSearch: '', sorting: null });
    });
    const id = result.current.presets[0].id;
    act(() => {
      result.current.remove(id);
    });
    expect(result.current.presets).toHaveLength(0);
  });

  it('should get preset by id', () => {
    const { result } = renderHook(() => useFilterPresets('get'));
    act(() => {
      result.current.save('Find Me', { filters: {}, debouncedSearch: '', sorting: null });
    });
    const found = result.current.get('test-uuid-1');
    expect(found?.name).toBe('Find Me');
  });

  it('should return null for unknown id', () => {
    const { result } = renderHook(() => useFilterPresets('miss'));
    expect(result.current.get('nope')).toBeNull();
  });

  it('marks one preset as default and clears it on the rest', () => {
    let counter = 0;
    vi.mocked(crypto.randomUUID).mockImplementation(
      () => `uuid-${counter++}` as unknown as `${string}-${string}-${string}-${string}-${string}`,
    );
    const { result } = renderHook(() => useFilterPresets('def'));
    act(() => {
      result.current.save('A', { filters: {}, debouncedSearch: '', sorting: null });
      result.current.save('B', { filters: {}, debouncedSearch: '', sorting: null });
    });
    expect(result.current.presets.map((p) => p.name)).toEqual(['B', 'A']);
    const [first, second] = result.current.presets.map((p) => p.id);
    act(() => result.current.setDefault(first));
    expect(result.current.getDefault()?.id).toBe(first);
    // setting another default moves the flag
    act(() => result.current.setDefault(second));
    expect(result.current.getDefault()?.id).toBe(second);
    // toggling the current default off leaves no default
    act(() => result.current.setDefault(second));
    expect(result.current.getDefault()).toBeNull();
  });

  it('should limit to 10 presets', () => {
    let counter = 0;
    vi.mocked(crypto.randomUUID).mockImplementation(
      () => `uuid-${counter++}` as unknown as `${string}-${string}-${string}-${string}-${string}`,
    );
    const { result } = renderHook(() => useFilterPresets('limit'));
    act(() => {
      for (let i = 0; i < 12; i++) {
        result.current.save(`P${i}`, { filters: {}, debouncedSearch: '', sorting: null });
      }
    });
    expect(result.current.presets.map((p) => p.name)).toEqual(
      Array.from({ length: 10 }, (_, i) => `P${11 - i}`),
    );
  });

  it('reloads storage after the last consumer leaves, including StrictMode remounts', () => {
    const first = renderHook(() => useFilterPresets('remount'), { wrapper: StrictMode });
    act(() =>
      first.result.current.save('Before', { filters: {}, debouncedSearch: '', sorting: null }),
    );
    first.unmount();
    const after = { id: 'after', name: 'After', filters: {}, search: '', sorting: null };
    localStorage.setItem('admin-table-presets:remount', JSON.stringify([after]));
    const second = renderHook(() => useFilterPresets('remount'), { wrapper: StrictMode });
    expect(second.result.current.presets).toEqual([after]);
  });

  it('shares batched actions across consumers without losing saved views', () => {
    vi.mocked(crypto.randomUUID)
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000001')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000002');
    const first = renderHook(() => useFilterPresets('shared'));
    const second = renderHook(() => useFilterPresets('shared'));
    const state = { filters: {}, debouncedSearch: '', sorting: null };
    act(() => {
      first.result.current.save('A', state);
      second.result.current.save('B', state);
    });
    expect(first.result.current.presets.map((p) => p.name)).toEqual(['B', 'A']);
    expect(second.result.current.presets).toBe(first.result.current.presets);
    const [b, a] = first.result.current.presets;
    act(() => {
      first.result.current.setDefault(a.id);
      second.result.current.remove(b.id);
    });
    expect(second.result.current.presets).toEqual([{ ...a, isDefault: true }]);
    expect(first.result.current.getDefault()?.id).toBe(a.id);
  });

  it('loads the selected table immediately and keeps writes in its own key', () => {
    const venue = { id: 'v', name: 'Venues', filters: {}, search: 'v', sorting: null };
    const event = { ...venue, id: 'e', name: 'Events', search: 'e' };
    localStorage.setItem('admin-table-presets:venues', JSON.stringify([venue]));
    localStorage.setItem('admin-table-presets:events', JSON.stringify([event]));
    const { result, rerender } = renderHook(({ table }) => useFilterPresets(table), {
      initialProps: { table: 'venues' },
    });
    expect(result.current.presets).toEqual([venue]);
    rerender({ table: 'events' });
    expect(result.current.presets).toEqual([event]);
    act(() =>
      result.current.save('New event view', { filters: {}, debouncedSearch: '', sorting: null }),
    );
    expect(result.current.presets.map((p) => p.name)).toEqual(['New event view', 'Events']);
    expect(JSON.parse(localStorage.getItem('admin-table-presets:venues')!)).toEqual([venue]);
  });

  it.each(['null', '{}', '1', '"invalid"', '{'])('ignores malformed stored root %s', (raw) => {
    localStorage.setItem('admin-table-presets:corrupt', raw);
    const { result } = renderHook(() => useFilterPresets('corrupt'));
    expect(result.current.presets).toEqual([]);
    expect(result.current.getDefault()).toBeNull();
  });

  it('drops malformed entries and caps loaded views', () => {
    const valid = {
      id: 'ok',
      name: 'Valid',
      filters: {},
      search: '',
      sorting: { column: 'name', direction: 'asc' },
      isDefault: true,
    };
    localStorage.setItem(
      'admin-table-presets:validated',
      JSON.stringify([
        null,
        {},
        { ...valid, filters: [] },
        { ...valid, sorting: [] },
        { ...valid, sorting: { column: 'name', direction: 'sideways' } },
        { ...valid, isDefault: 'true' },
        valid,
        ...Array.from({ length: 15 }, (_, i) => ({ ...valid, id: String(i), isDefault: false })),
      ]),
    );
    const { result } = renderHook(() => useFilterPresets('validated'));
    expect(result.current.presets).toHaveLength(10);
    expect(result.current.getDefault()).toEqual(valid);
    expect(result.current.presets.map((p) => p.id)).toEqual([
      'ok',
      ...Array.from({ length: 9 }, (_, i) => String(i)),
    ]);
  });

  it('keeps mounted consumers usable when storage writes fail', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const first = renderHook(() => useFilterPresets('quota'));
    act(() =>
      first.result.current.save('Session view', {
        filters: {},
        debouncedSearch: '',
        sorting: null,
      }),
    );
    const second = renderHook(() => useFilterPresets('quota'));
    expect(second.result.current.presets[0].name).toBe('Session view');
    act(() => second.result.current.remove('test-uuid-1'));
    expect(first.result.current.presets).toEqual([]);
  });

  it('handles a blocked storage getter without losing session changes', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useFilterPresets('blocked'));
    expect(result.current.presets).toEqual([]);
    act(() =>
      result.current.save('Session view', { filters: {}, debouncedSearch: '', sorting: null }),
    );
    expect(result.current.presets).toHaveLength(1);
  });

  it('shares one storage listener, filters unrelated events, and handles clear', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = renderHook(() => useFilterPresets('sync'));
    const second = renderHook(() => useFilterPresets('sync'));
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    const read = vi.spyOn(Storage.prototype, 'getItem');
    act(() => {
      for (let i = 0; i < 100; i++)
        window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    });
    expect(read).not.toHaveBeenCalled();
    const preset = { id: 'sync', name: 'Other tab', filters: {}, search: '', sorting: null };
    act(() => {
      localStorage.setItem('admin-table-presets:sync', JSON.stringify([preset]));
      window.dispatchEvent(new StorageEvent('storage', { key: 'admin-table-presets:sync' }));
    });
    expect(read).toHaveBeenCalledOnce();
    expect(first.result.current.presets).toEqual([preset]);
    expect(second.result.current.presets).toBe(first.result.current.presets);
    const snapshot = first.result.current.presets;
    act(() =>
      window.dispatchEvent(new StorageEvent('storage', { key: 'admin-table-presets:sync' })),
    );
    expect(first.result.current.presets).toBe(snapshot);
    first.unmount();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(second.result.current.presets).toEqual([]);
    second.unmount();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
  });

  it('avoids writes for missing ids and preserves the current default', () => {
    const { result } = renderHook(() => useFilterPresets('noop'));
    act(() => result.current.save('Default', { filters: {}, debouncedSearch: '', sorting: null }));
    act(() => result.current.setDefault('test-uuid-1'));
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const snapshot = result.current.presets;
    act(() => {
      result.current.remove('missing');
      result.current.setDefault('missing');
    });
    expect(write).not.toHaveBeenCalled();
    expect(result.current.presets).toBe(snapshot);
    expect(result.current.getDefault()?.id).toBe('test-uuid-1');
  });
});
