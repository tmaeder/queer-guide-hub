import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider, useTheme } from '../ThemeProvider';
import { createMediaQueryMock } from '@/test/mediaQueryMock';

const QUERY = '(prefers-color-scheme: dark)';
let media: ReturnType<typeof createMediaQueryMock>;
const wrapper = ({ children }: { children: ReactNode }) => (
  <ThemeProvider defaultTheme="light">{children}</ThemeProvider>
);
const systemWrapper = ({ children }: { children: ReactNode }) => (
  <ThemeProvider>{children}</ThemeProvider>
);
beforeEach(() => {
  localStorage.clear();
  media = createMediaQueryMock();
  vi.spyOn(window, 'matchMedia').mockImplementation(media.matchMedia);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.classList.remove('light', 'dark');
  document.querySelectorAll('meta[data-theme-test]').forEach((meta) => meta.remove());
});

describe('ThemeProvider', () => {
  it('provides the default theme without allocating an OS observer for explicit mode', () => {
    const { result } = renderHook(() => useTheme(), { wrapper });
    expect(result.current.theme).toBe('light');
    expect(result.current.resolvedTheme).toBe('light');
    expect(media.matchMedia).not.toHaveBeenCalled();
  });

  it('persists changes, updates classes and metadata, and keeps the setter stable', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.dataset.themeTest = '';
    document.head.append(meta);
    document.documentElement.classList.add('unrelated');
    const { result } = renderHook(() => useTheme(), { wrapper });
    const setter = result.current.setTheme;
    act(() => setter('dark'));
    expect(result.current.theme).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(localStorage.getItem('ui-theme')).toBe('dark');
    expect(document.documentElement).toHaveClass('dark', 'unrelated');
    expect(document.documentElement).not.toHaveClass('light');
    expect(meta.content).toBe('#0E1014');
    expect(result.current.setTheme).toBe(setter);
    act(() => setter('light'));
    expect(document.documentElement).toHaveClass('light');
    expect(meta.content).toBe('#F5F5F5');
    document.documentElement.classList.remove('unrelated');
  });

  it('loads a valid choice from the configured storage key', () => {
    localStorage.setItem('custom-theme', 'dark');
    const customWrapper = ({ children }: { children: ReactNode }) => (
      <ThemeProvider storageKey="custom-theme">{children}</ThemeProvider>
    );
    const { result } = renderHook(() => useTheme(), { wrapper: customWrapper });
    expect(result.current.theme).toBe('dark');
    expect(media.matchMedia).not.toHaveBeenCalled();
    act(() => result.current.setTheme('light'));
    expect(localStorage.getItem('custom-theme')).toBe('light');
    expect(localStorage.getItem('ui-theme')).toBeNull();
  });

  it.each(['', 'garbage', 'null', '"dark"'])('ignores invalid stored theme %j', (stored) => {
    localStorage.setItem('ui-theme', stored);
    const { result } = renderHook(() => useTheme(), { wrapper });
    expect(result.current.theme).toBe('light');
    expect(document.documentElement).toHaveClass('light');
    expect(document.documentElement.classList.contains(stored || 'invalid')).toBe(false);
  });

  it('continues with the default if a storage read throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const { result } = renderHook(() => useTheme(), { wrapper });
    expect(result.current.theme).toBe('light');
  });

  it('continues in memory if a storage write throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const { result } = renderHook(() => useTheme(), { wrapper });
    act(() => result.current.setTheme('dark'));
    expect(result.current.resolvedTheme).toBe('dark');
    expect(document.documentElement).toHaveClass('dark');
  });

  it('works when accessing localStorage itself throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const { result } = renderHook(() => useTheme(), { wrapper });
    act(() => result.current.setTheme('dark'));
    expect(result.current.resolvedTheme).toBe('dark');
  });

  it('reads the system preference immediately and follows live changes', () => {
    media.setMatches(QUERY, true);
    const { result, unmount } = renderHook(() => useTheme(), { wrapper: systemWrapper });
    expect(result.current.theme).toBe('system');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(media.matchMedia).toHaveBeenCalledExactlyOnceWith(QUERY);
    expect(media.listenerCount).toBe(1);
    act(() => media.setMatches(QUERY, false));
    expect(result.current.resolvedTheme).toBe('light');
    unmount();
    expect(media.listenerCount).toBe(0);
  });

  it('detaches for explicit mode and reads the current preference when returning to system', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: systemWrapper });
    act(() => result.current.setTheme('light'));
    expect(media.listenerCount).toBe(0);
    act(() => media.setMatches(QUERY, true));
    expect(result.current.resolvedTheme).toBe('light');
    act(() => result.current.setTheme('system'));
    expect(result.current.resolvedTheme).toBe('dark');
    expect(media.listenerCount).toBe(1);
    expect(media.matchMedia).toHaveBeenCalledTimes(2);
  });
});
