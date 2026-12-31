/**
 * @vitest-environment jsdom
 */
import '@/i18n';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  occurrence: vi.fn(),
}));
vi.mock('@/hooks/usePageFetchers', () => ({ fetchEventBySlugOrId: mocks.fetch }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: mocks.rpc,
  untypedFrom: mocks.from,
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, session: null, loading: false }),
}));
vi.mock('@/hooks/useVisitedPlaceLookup', () => ({
  useVisitedPlaceLookup: () => ({ has: () => false, getKind: () => null, isEmpty: true }),
}));
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => <div data-testid="map" /> }));
vi.mock('@/components/admin/AdminEditButton', () => ({ AdminEditButton: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));

import {
  EventWhere,
  EventMasthead,
  fetchEvent,
  type EventWithRelations,
} from '../EventDetail.parts';

const event = {
  id: '6d822977-7aa8-407b-86b3-58a9ac12fad1',
  slug: 'synthetic-public-event',
  title: 'Synthetic public event',
  venue_id: 'd5d45cef-7c89-4d1f-81ed-8c0855b2115f',
  venues: null,
  is_public: true,
  review_status: 'approved',
  status: 'active',
  duplicate_of_id: null,
  safety_gated: false,
  gated_location_private: false,
  venue_name: null,
  address: null,
  latitude: null,
  longitude: null,
  city: 'Berlin',
  country: 'Germany',
  cities: { id: 'city', slug: 'berlin', name: 'Berlin' },
  countries: { id: 'country', slug: 'germany', name: 'Germany' },
  start_date: '2099-06-27T12:00:00Z',
  end_date: null,
  schedule: null,
} as unknown as EventWithRelations;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.fetch.mockResolvedValue(event);
  mocks.rpc.mockResolvedValue({
    data: { name: 'Example Hall', address: '10 Example Street' },
    error: null,
  });
  const chain = {
    select: () => chain,
    eq: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: mocks.occurrence,
  };
  mocks.from.mockReturnValue(chain);
});

describe('event-only place fallback', () => {
  it('loads the exact event and shows unlinked name/address, never a venue card or map pin', async () => {
    const loaded = await fetchEvent(event.slug!, undefined);
    expect(loaded).not.toBeNull();
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('directory_event_place', {
      p_event: event.id,
    });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(loaded?.venues).toBeNull();
    expect(loaded?.venue_id).toBe(event.venue_id);
    expect(event.venue_name).toBeNull();
    expect(event.address).toBeNull();
    const { container } = renderWithProviders(
      <>
        <EventMasthead
          event={loaded!}
          cityName="Berlin"
          countryName="Germany"
          cityLink="/city/berlin"
          countryLink="/country/germany"
        />
        <EventWhere event={loaded!} venueRef={{ current: null }} onOrganizerClick={() => {}} />
      </>,
    );
    expect(screen.getAllByText('Example Hall').length).toBeGreaterThan(0);
    expect(screen.getByText('10 Example Street')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /open venue|example hall/i })).toBeNull();
    expect(container.querySelector('a[href^="/venues/"]')).toBeNull();
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(screen.queryByTestId('map')).toBeNull();
    const href = screen.getByRole('link', { name: 'Directions' }).getAttribute('href');
    expect(new URL(href!).searchParams.get('destination')).toBe(
      '10 Example Street, Berlin, Germany',
    );
  });

  it('keeps own venue name and handles an RPC failure without losing the event', async () => {
    const own = { ...event, venue_name: 'Official Event Hall' };
    mocks.fetch.mockResolvedValue(own);
    expect(await fetchEvent(event.slug!, undefined)).toEqual({
      ...own,
      address: '10 Example Street',
    });
    mocks.rpc.mockRejectedValue(new Error('network unavailable'));
    expect(await fetchEvent(event.slug!, undefined)).toEqual(own);
  });

  it('applies the fallback before AgendaQ occurrence hydration without changing its semantics', async () => {
    const indexed = {
      ...event,
      schedule: { source: 'agendaq-raw', kind: 'recurrence' },
    };
    const occurrence = { open_at: '2099-07-04T12:00:00Z', close_at: '2099-07-04T16:00:00Z' };
    mocks.fetch.mockResolvedValue(indexed);
    mocks.occurrence.mockResolvedValue({ data: occurrence, error: null });
    const loaded = await fetchEvent(event.slug!, undefined);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('directory_event_place', {
      p_event: event.id,
    });
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith('event_dates');
    expect(loaded).toMatchObject({
      venue_name: 'Example Hall',
      address: '10 Example Street',
      venues: null,
      indexed_occurrence: occurrence,
      source_span: { start_date: event.start_date, end_date: event.end_date },
      start_date: occurrence.open_at,
      end_date: occurrence.close_at,
    });
  });
});
