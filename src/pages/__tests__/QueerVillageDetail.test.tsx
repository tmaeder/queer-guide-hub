/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const village = vi.hoisted(() => ({ data: null as unknown }));
const venueState = vi.hoisted(() => ({ venues: [] as unknown[] }));

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, session: null, loading: false }),
}));
// See the matching note in EventDetail.test.tsx. `GatedDetailFallback` asks
// `gated_entity_exists` before choosing between the sign-in gate and the
// not-found stop, and `useAuth` above makes every case here signed-out, which
// is precisely when that query runs. Unmocked, this "unit" test issues a live
// request to the production database and its result depends on prod latency —
// it failed on 2026-09-05 for that reason alone, with no code change.
//
// `data: false` = nothing is gated, so the not-found branch below is reached.
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: () => Promise.resolve({ data: false, error: null }),
}));
vi.mock('@/hooks/useFavorites', () => ({
  useFavorites: () => ({ toggleFavorite: vi.fn(), isFavorited: () => false }),
}));
vi.mock('@/hooks/useVenues', () => ({
  useVenuesQuery: () => ({
    venues: venueState.venues,
    loading: false,
    isFetching: false,
    error: null,
  }),
}));
vi.mock('@/hooks/useEvents', () => ({
  useEventsQuery: () => ({ events: [], loading: false, isFetching: false, error: null }),
}));
vi.mock('@/hooks/useEntityDetail', () => ({
  useEntityDetail: () => ({ data: village.data, isLoading: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/useSlugRedirect', () => ({ useSlugRedirect: () => null }));
vi.mock('@/hooks/useTripSafety', () => ({
  useTripSafety: () => ({
    status: 'ready',
    hasCriminalizedDestination: false,
    hasDeathPenaltyDestination: false,
  }),
}));
// maplibre's worker URL is not resolvable under vitest.
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => <div data-testid="map" /> }));
vi.mock('@/components/discovery/SimilarItems', () => ({ SimilarItems: () => null }));
vi.mock('@/components/discovery/PersonalitiesForEntity', () => ({
  PersonalitiesForEntity: () => null,
}));
vi.mock('@/components/tags/MoreLikeThisByTag', () => ({ MoreLikeThisByTag: () => null }));
vi.mock('@/components/marketplace/MarketplaceForVillage', () => ({
  MarketplaceForVillage: () => null,
}));
vi.mock('@/components/marks/MarkVisitedButton', () => ({ MarkVisitedButton: () => null }));
// Admin/report affordances reach for AuthProvider + admin roles; neither is
// what this file is testing.
vi.mock('@/components/admin/AdminEditButton', () => ({ AdminEditButton: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));
vi.mock('@/components/admin/inline/Editable', () => ({
  Editable: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/trips/TripCoveringBanner', () => ({ TripCoveringBanner: () => null }));
vi.mock('@/components/trips/PlanTripFromHereButton', () => ({
  PlanTripFromHereButton: (p: { label: string }) => <button type="button">{p.label}</button>,
}));

import QueerVillageDetail from '../QueerVillageDetail';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter initialEntries={['/villages/chueca']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/villages/:slug" element={<QueerVillageDetail />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('QueerVillageDetail', () => {
  it('renders the subway not-found stop when there is no such village', async () => {
    village.data = null;
    renderPage();
    // GatedDetailFallback runs an async gated_entity_exists check for
    // signed-out visitors before falling back to the not-found UI — same
    // reason EventDetail's equivalent test awaits findByText.
    expect(await screen.findByText('No such district.')).toBeInTheDocument();
  });

  it('shows the translated description for the active language', async () => {
    const { default: i18n } = await import('@/i18n');
    await i18n.changeLanguage('de');
    try {
      village.data = {
        id: 'v1',
        name: 'Chueca',
        slug: 'chueca',
        description: 'In central Madrid.',
        description_i18n: { de: 'Im Zentrum von Madrid.' },
        created_at: '2024-01-01',
      };
      renderPage();
      expect(document.body.textContent).toContain('Im Zentrum von Madrid.');
      expect(document.body.textContent).not.toContain('In central Madrid.');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('renders the single with its masthead and census', () => {
    village.data = {
      id: 'v1',
      name: 'Chueca',
      slug: 'chueca',
      description: 'Madrid’s gay district.',
      history: 'Since the 1980s.',
      created_at: '2024-01-01',
      cities: { id: 'c1', slug: 'madrid', name: 'Madrid' },
      countries: { id: 'co1', slug: 'spain', name: 'Spain', equality_score: 85 },
    };
    renderPage();
    expect(document.body.textContent).toContain('Madrid’s gay district.');
    expect(screen.getByRole('heading', { level: 1, name: 'Chueca' })).toBeInTheDocument();
    expect(screen.getByText(/^District · /)).toBeInTheDocument();
    expect(screen.queryByText(/Green line/)).not.toBeInTheDocument();
    // The census row always renders (city and country keep it non-empty), but
    // zero counts are dropped: with no venues and no events it reads "Madrid ·
    // Spain", not "0 stops · 0 departures · Madrid".
    expect(document.body.textContent).toMatch(/Madrid · Spain/);
    expect(document.body.textContent).not.toMatch(/stops ·|departures ·/);
  });

  it('gathers onward navigation into one block led by the parent city', () => {
    village.data = {
      id: 'v1',
      name: 'Chueca',
      slug: 'chueca',
      created_at: '2024-01-01',
      cities: { id: 'c1', slug: 'madrid', name: 'Madrid' },
      countries: { id: 'co1', slug: 'spain', name: 'Spain', equality_score: 85 },
    };
    const { container } = renderPage();
    expect(container.querySelector('#city')).toBeNull();
    expect(container.querySelector('#village-end-of-line')).toBeNull();
    expect(screen.queryByText('Looking for another district?')).toBeNull();
    const onward = container.querySelector('#location-explore-more')!.closest('section')!;
    expect(onward.hidden).toBe(false);
    expect(within(onward).getByText('Madrid')).toBeInTheDocument();
    expect(screen.queryByText('More in Madrid')).toBeNull();
  });

  it('carries the safety layer the village page never had', () => {
    village.data = {
      id: 'v1',
      name: 'Chueca',
      slug: 'chueca',
      created_at: '2024-01-01',
      cities: { id: 'c1', slug: 'madrid', name: 'Madrid' },
      countries: { id: 'co1', slug: 'spain', name: 'Spain', equality_score: 85 },
    };
    renderPage();
    // GeoSafetyVerdict. Before this rebuild a village in a criminalising
    // country rendered exactly like one in Berlin.
    // Labelled as the legal record, not a local safety rating.
    expect(screen.getAllByText(/Legal equality/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Safety')).not.toBeInTheDocument();
    // The tier, not the raw composite — the 0-100 number was retired.
    expect(screen.getAllByText(/equality/i).length).toBeGreaterThan(1);
    expect(screen.queryByText('85/100')).not.toBeInTheDocument();
  });

  it('shows the map with the walk and keeps planning under More actions', () => {
    venueState.venues = [{ id: 'venue1', name: 'Local cafe', slug: 'local-cafe' }];
    village.data = {
      id: 'v1',
      name: 'Chueca',
      slug: 'chueca',
      history: 'Since the 1980s.',
      created_at: '2024-01-01',
      latitude: 40.423,
      longitude: -3.699,
      cities: { id: 'c1', slug: 'madrid', name: 'Madrid' },
      countries: { id: 'co1', slug: 'spain', name: 'Spain', equality_score: 85 },
    };
    renderPage();
    const walk = document.getElementById('walk')!;
    const about = document.getElementById('about')!;
    expect(walk.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('map')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the full map' }).getAttribute('href')).toContain(
      'lat=40.4230',
    );
    expect(screen.queryByRole('button', { name: /Plan a trip/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('button', { name: /Plan a trip/ })).toBeVisible();
    venueState.venues = [];
  });

  it('offers one canonical save action', () => {
    village.data = {
      id: 'v1',
      name: 'Chueca',
      slug: 'chueca',
      created_at: '2024-01-01',
      cities: { id: 'c1', slug: 'madrid', name: 'Madrid' },
      countries: { id: 'co1', slug: 'spain', name: 'Spain', equality_score: 85 },
    };
    renderPage();
    expect(screen.getAllByRole('button', { name: 'Save to favorites' })).toHaveLength(1);
  });
});
