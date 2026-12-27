/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const state = vi.hoisted(() => ({ event: null as unknown }));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, session: null, loading: false }),
}));
// `GatedDetailFallback` asks `gated_entity_exists` before it can decide between
// "sign in to see this" and "no such event", and `useAuth` above makes every
// case here a SIGNED-OUT one, which is exactly when that query is enabled.
// Unmocked, `untypedRpc` reaches the real client and this unit test issues a
// live request to production: it then passes or fails on how fast prod happens
// to be, which is not a property of EventDetail. It failed for real on
// 2026-09-05 while the database was slow, taking `test` — a required check —
// red on main and blocking every open PR.
//
// Default `data: false` = "nothing is gated", so the not-found branch resolves
// immediately and the assertions below keep their original meaning.
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: () => Promise.resolve({ data: false, error: null }),
}));
vi.mock('@/hooks/useTrackEvent', () => ({ useTrackEvent: () => ({ track: vi.fn() }) }));
vi.mock('@/hooks/useTrackView', () => ({ useTrackView: () => {} }));
vi.mock('@/hooks/useEntityTripStatus', () => ({
  useEntityTripStatus: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/hooks/useSlugRedirect', () => ({ useSlugRedirect: () => null }));
const useMeta = vi.fn();
vi.mock('@/hooks/useMeta', () => ({ useMeta: (o: unknown) => useMeta(o) }));
vi.mock('@/hooks/usePageFetchers', () => ({ upsertEventAttendance: vi.fn() }));
vi.mock('../EventDetail.parts', async (orig) => {
  const actual = await orig<typeof import('../EventDetail.parts')>();
  return { ...actual, fetchEvent: () => Promise.resolve(state.event) };
});
// maplibre's worker URL is not resolvable under vitest.
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => <div data-testid="map" /> }));
vi.mock('@/components/admin/AdminEditButton', () => ({ AdminEditButton: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));
vi.mock('@/components/events/EventMoreEvents', () => ({ EventMoreEvents: () => null }));
vi.mock('@/components/discovery/MilestonesForEntity', () => ({ MilestonesForEntity: () => null }));

import EventDetail from '../EventDetail';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter initialEntries={['/events/pride-march']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/events/:slug" element={<EventDetail />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('EventDetail', () => {
  beforeEach(() => {
    useMeta.mockClear();
  });

  it('renders without crashing', () => {
    state.event = null;
    const { container } = renderPage();
    expect(container).toBeTruthy();
  });

  it('renders the gated/not-found fallback rather than an empty shell', async () => {
    state.event = null;
    renderPage();
    expect(await screen.findByText(/Event Not Found/i)).toBeInTheDocument();
  });

  it('noindexes a missing event instead of shipping a self-referential canonical', async () => {
    // A dead/mistyped event slug used to call useMeta with `event?.title ??
    // undefined` (falls back to the default "Queer Guide" title) and no
    // `noIndex` at all — an indexable soft 404, same class as TagDetail's fix.
    state.event = null;
    renderPage();
    await screen.findByText(/Event Not Found/i);
    await waitFor(() => {
      const last = useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;
      expect(last?.noIndex).toBe(true);
    });
    const last = useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(last?.title).toBe('Event not found');
  });

  describe('structured data and Meet link', () => {
    const event = {
      id: 'e1',
      slug: 'pride-march',
      title: 'Market Days',
      event_type: 'festival',
      status: 'active',
      start_date: '2099-08-06T00:00:00Z',
      end_date: '2099-08-08T00:00:00Z',
      timezone: 'America/Chicago',
      city_id: 'c1',
      city: 'Chicago',
      country: 'US',
    };
    const lastMeta = () => useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;

    it('publishes no exact day for a projected date', async () => {
      state.event = { ...event, date_status: 'projected' };
      const { container } = renderPage();
      await waitFor(() => expect(lastMeta()?.title).toBe('Market Days'));
      expect(lastMeta().jsonLd).toBeUndefined();
      expect(JSON.stringify(lastMeta())).not.toContain('2099-08-0');
      for (const link of container.querySelectorAll('a[href*="/meet"]')) {
        expect(link.getAttribute('href')).not.toMatch(/2099|start=|end=/);
      }
    });

    it('keeps the dates of a confirmed event', async () => {
      state.event = { ...event, date_status: 'confirmed' };
      renderPage();
      await waitFor(() => expect(lastMeta()?.title).toBe('Market Days'));
      expect(lastMeta().jsonLd).toMatchObject({ '@type': 'Event', startDate: event.start_date });
    });
  });
});
