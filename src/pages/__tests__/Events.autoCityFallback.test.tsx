/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * An automatically picked city with no upcoming events is replaced by every
 * city BEFORE the empty list paints. The bug: PageSpeed (Council Bluffs, Iowa)
 * got "0 events near Council Bluffs", and the coverage note added above that
 * empty list pushed the header down (CLS 0.023 on /events).
 */

const state = vi.hoisted(() => ({
  city: 'Council Bluffs',
  upcoming: 0 as number | undefined,
  requests: [] as Array<{ filters: { cities?: string[] } } | null>,
  feedEvents: [] as unknown[],
  scopedEvents: [] as unknown[],
  worldwideLoading: false,
}));

vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/hooks/useEvents', () => ({
  useEventsFeed: (request: { filters: { cities?: string[] } } | null) => {
    state.requests.push(request);
    const scoped = (request?.filters.cities ?? []).length > 0;
    const pending = !scoped && state.worldwideLoading;
    return {
      events: pending ? [] : scoped ? state.scopedEvents : state.feedEvents,
      loading: pending,
      settled: !pending,
      loadingMore: false,
      error: null,
      refetch: vi.fn(),
      loadMore: vi.fn(),
      hasMore: false,
      datasetTotal: 0,
    };
  },
  updateEventAttendance: vi.fn(),
}));
vi.mock('@/hooks/useEventWindowCounts', () => ({
  useEventWindowCounts: (city: string | null) => ({
    data: city ? { upcoming: state.upcoming } : { upcoming: 500 },
  }),
}));
vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
vi.mock('@/hooks/useObservanceIndex', () => ({
  useObservancesIndex: () => ({
    data: [
      {
        id: 'o1',
        slug: 'lgbt-history-month',
        name: 'LGBT+ History Month',
        starts: new Date().toISOString().slice(0, 10),
      },
    ],
  }),
}));
vi.mock('@/hooks/useVisitorLocation', () => ({
  useVisitorLocation: () => ({ location: { city: state.city }, loading: false }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/hooks/useActiveTrip', () => ({
  useActiveTrip: () => ({
    trip: null,
    setTrip: vi.fn(),
    addToTrip: vi.fn(),
    removeFromTrip: vi.fn(),
    isInTrip: () => false,
  }),
  ActiveTripProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import Events from '../Events';

function renderAt(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={qc}>
        <Events />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('Events — empty automatic city', () => {
  beforeEach(() => {
    state.city = 'Council Bluffs';
    state.upcoming = 0;
    state.requests = [];
    state.feedEvents = [];
    state.scopedEvents = [];
    state.worldwideLoading = false;
  });

  it('shows every city with a note, and never the empty "near" header', () => {
    const { container } = renderAt('/events');
    expect(container.textContent).not.toMatch(/0 events near Council Bluffs/);
    expect(screen.getByText(/No upcoming events listed near Council Bluffs/)).toBeTruthy();
    // The request the list settles on is worldwide.
    expect(state.requests.at(-1)?.filters.cities ?? []).toEqual([]);
  });

  it('falls back on an empty first page even before the city count arrives', () => {
    state.upcoming = undefined;
    renderAt('/events');
    expect(state.requests.at(-1)?.filters.cities ?? []).toEqual([]);
  });

  it('does not show the awareness-day chips while the worldwide list is still loading', () => {
    // Latching on the empty city's page put the chips under the loading
    // skeleton, ~2000px down, and they jumped up when the results replaced it
    // (PageSpeed CLS 0.082 on /events).
    state.worldwideLoading = true;
    renderAt('/events');
    expect(state.requests.at(-1)?.filters.cities ?? []).toEqual([]);
    expect(screen.queryByRole('group', { name: /Awareness day/i })).toBeNull();
  });

  it('keeps a city the reader asked for, even when it is empty', () => {
    const { container } = renderAt('/events?cities=Council%20Bluffs');
    expect(state.requests.at(-1)?.filters.cities).toEqual(['Council Bluffs']);
    expect(container.textContent).not.toMatch(/No upcoming events listed near/);
  });

  it('keeps an automatic city that has events (positive control)', () => {
    // Without this, a page that ALWAYS dropped the automatic city would pass
    // every test above.
    state.city = 'Berlin';
    state.upcoming = 12;
    state.scopedEvents = [
      {
        id: 'e1',
        title: 'Berlin night',
        slug: 'berlin-night',
        city: 'Berlin',
        start_date: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ];
    renderAt('/events');
    expect(state.requests.at(-1)?.filters.cities).toEqual(['Berlin']);
    expect(screen.queryByText(/No upcoming events listed near/)).toBeNull();
  });
});
