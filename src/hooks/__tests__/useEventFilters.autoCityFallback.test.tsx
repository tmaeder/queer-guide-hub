import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * An automatically picked city with no upcoming events must not strand the
 * reader on an empty list. PageSpeed runs from Council Bluffs, Iowa, which has
 * none: the page showed "0 events near Council Bluffs", and the coverage note
 * that appears above an empty list pushed the header down (CLS 0.023).
 *
 * The fallback may only ever drop a city the PAGE chose. A city the reader
 * chose, by link or by hand, stays, empty or not.
 */

const visitorLocation = { value: null as { city?: string } | null };

vi.mock('@/hooks/useVisitorLocation', () => ({
  useVisitorLocation: () => ({ location: visitorLocation.value, loading: false }),
}));
vi.mock('@/hooks/useAccessibilityAttributes', () => ({
  useAccessibilityAttributes: () => ({ accessibilityAttributes: [] }),
}));
vi.mock('@/hooks/useTargetGroups', () => ({
  useTargetGroups: () => ({ targetGroups: [] }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));

import { useEventFilters } from '../useEventFilters';

const wrapperFor =
  (url: string) =>
  ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );

describe('useEventFilters — empty automatic city falls back to every city', () => {
  beforeEach(() => {
    visitorLocation.value = { city: 'Council Bluffs' };
  });

  it('drops the automatic city and says why', () => {
    const { result } = renderHook(() => useEventFilters(), { wrapper: wrapperFor('/events') });
    // Positive control: the page did scope to the visitor's city first.
    expect(result.current.request.filters).toMatchObject({ cities: ['Council Bluffs'] });
    expect(result.current.isAutoCityOnly).toBe(true);

    act(() => result.current.fallBackToWorldwide());

    expect(result.current.request.filters.cities ?? []).toEqual([]);
    expect(result.current.autoLocationLabel).toBeNull();
    expect(result.current.isAutoCityOnly).toBe(false);
    expect(result.current.worldwideBecauseEmpty).toBe('Council Bluffs');
  });

  it('never drops a city that came from the link', () => {
    const { result } = renderHook(() => useEventFilters(), {
      wrapper: wrapperFor('/events?cities=Council%20Bluffs'),
    });
    expect(result.current.isAutoCityOnly).toBe(false);

    act(() => result.current.fallBackToWorldwide());

    expect(result.current.request.filters).toMatchObject({ cities: ['Council Bluffs'] });
    expect(result.current.worldwideBecauseEmpty).toBeNull();
  });

  it('does not drop the automatic city once the reader adds another filter', () => {
    const { result } = renderHook(() => useEventFilters(), { wrapper: wrapperFor('/events') });
    act(() => result.current.setEventTypes(['party']));
    expect(result.current.isAutoCityOnly).toBe(false);

    act(() => result.current.fallBackToWorldwide());

    expect(result.current.request.filters).toMatchObject({ cities: ['Council Bluffs'] });
  });

  it('stops explaining the fallback once the reader picks a city', () => {
    const { result } = renderHook(() => useEventFilters(), { wrapper: wrapperFor('/events') });
    act(() => result.current.fallBackToWorldwide());
    act(() => result.current.setCities(['Berlin']));

    expect(result.current.worldwideBecauseEmpty).toBeNull();
  });
});
