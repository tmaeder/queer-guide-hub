/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const state = vi.hoisted(() => ({
  city: null as unknown,
  user: null as null | { id: string },
  venuesQuery: vi.fn(),
  eventsQuery: vi.fn(),
  fetchCityImage: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: state.user,
    session: state.user ? { user: state.user } : null,
    loading: false,
  }),
}));
vi.mock('@/hooks/useFavorites', () => ({
  useFavorites: () => ({ toggleFavorite: vi.fn(), isFavorited: () => false }),
}));
vi.mock('@/hooks/useCityImages', () => ({
  useCityImages: () => ({ fetchCityImage: state.fetchCityImage }),
}));
vi.mock('@/hooks/useNews', () => ({
  useNewsArticles: () => ({ articles: [], loading: false, error: null, refetch: vi.fn() }),
  incrementArticleViews: vi.fn(),
}));
vi.mock('@/hooks/useVenues', () => ({
  useVenuesQuery: (filters: unknown) => {
    state.venuesQuery(filters);
    return { venues: [], loading: false, isFetching: false, error: null };
  },
}));
vi.mock('@/hooks/useEvents', () => ({
  useEventsQuery: (filters: unknown) => {
    state.eventsQuery(filters);
    return { events: [], loading: false, isFetching: false, error: null };
  },
}));
vi.mock('@/hooks/usePlaces', () => ({
  useOptimizedCity: () => ({ city: state.city, loading: false, refetch: vi.fn() }),
  useOptimizedCountry: () => ({ country: null, loading: false }),
}));
vi.mock('@/hooks/useQueerVillages', () => ({
  useQueerVillages: () => ({ villages: [], loading: false, error: null }),
}));
vi.mock('@/hooks/useNearestAirport', () => ({
  useNearestAirport: () => ({ nearestAirport: null }),
}));
vi.mock('@/hooks/useTrackEvent', () => ({ useTrackEvent: () => ({ track: vi.fn() }) }));
vi.mock('@/hooks/useTrackView', () => ({ useTrackView: () => {} }));
vi.mock('@/hooks/useTripSafety', () => ({
  useTripSafety: () => ({
    status: 'ready',
    hasCriminalizedDestination: false,
    hasDeathPenaltyDestination: false,
  }),
}));
// maplibre's worker URL is not resolvable under vitest.
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => <div data-testid="map" /> }));
vi.mock('@/hooks/useVisitedPlaceLookup', () => ({ useVisitedPlaceLookup: () => undefined }));
vi.mock('@/components/admin/AdminEditButton', () => ({ AdminEditButton: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));
vi.mock('@/components/trips/PlanTripFromHereButton', () => ({
  PlanTripFromHereButton: (p: { label: string }) => <button type="button">{p.label}</button>,
}));
vi.mock('@/components/trips/TripCoveringBanner', () => ({ TripCoveringBanner: () => null }));
vi.mock('@/components/trips/CreateTripDialog', () => ({ CreateTripDialog: () => null }));
vi.mock('@/components/discovery/SimilarItems', () => ({ SimilarItems: () => null }));
vi.mock('@/components/discovery/PersonalitiesForEntity', () => ({
  PersonalitiesForEntity: () => null,
}));
vi.mock('@/components/discovery/NearbyTriptych', () => ({ NearbyTriptych: () => null }));
vi.mock('@/components/discovery/TrendingStrip', () => ({ TrendingStrip: () => null }));
vi.mock('@/components/people/PeopleHereRail', () => ({ PeopleHereRail: () => null }));
vi.mock('@/components/personalization/SimilarCities', () => ({ SimilarCities: () => null }));
vi.mock('@/components/guides/GuidesRail', () => ({ GuidesRail: () => null }));
vi.mock('@/components/geo/CityLandmarksRail', () => ({ CityLandmarksRail: () => null }));
vi.mock('@/components/marketplace/MarketplaceForCity', () => ({ MarketplaceForCity: () => null }));
vi.mock('@/components/marketplace/CityLocalSupporterCaption', () => ({
  CityLocalSupporterCaption: () => null,
}));
vi.mock('@/components/travel/CityTravelHub', () => ({ CityTravelHub: () => null }));
vi.mock('@/components/weather/WeatherForecast', () => ({ WeatherForecast: () => null }));

import CityDetail from '../CityDetail';

const imageInvoke = vi
  .spyOn(supabase.functions, 'invoke')
  .mockResolvedValue({ data: null, error: null });

afterEach(() => {
  state.user = null;
  vi.clearAllMocks();
  state.fetchCityImage.mockReset().mockResolvedValue(null);
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const page = () => (
    <MemoryRouter initialEntries={['/city/berlin']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/city/:slug" element={<CityDetail />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(page());
  return { ...view, rerenderPage: () => view.rerender(page()) };
}

describe('CityDetail', () => {
  it('keeps flagged images quarantined without automatic image requests', async () => {
    state.city = {
      id: 'c1',
      name: 'Cleves',
      slug: 'cleves',
      image_flagged: true,
      image_url: 'https://img.test/munich.jpg',
      created_at: '2024-01-01',
    };
    await act(async () => {
      renderPage();
    });
    expect(state.fetchCityImage).not.toHaveBeenCalled();
    expect(imageInvoke).not.toHaveBeenCalled();
    expect(document.querySelector('img[src="https://img.test/munich.jpg"]')).toBeNull();
  });

  it('does not request an unscored stock fallback after a safe lookup misses', async () => {
    state.city = { id: 'c1', name: 'Cleves', slug: 'cleves', created_at: '2024-01-01' };
    await act(async () => {
      renderPage();
    });
    expect(state.fetchCityImage).toHaveBeenCalledTimes(1);
    expect(imageInvoke).not.toHaveBeenCalled();
  });

  it('hides a fetched image when the current city is subsequently flagged', async () => {
    const city = { id: 'c1', name: 'Berlin', slug: 'berlin', created_at: '2024-01-01' };
    state.city = city;
    state.fetchCityImage.mockResolvedValueOnce({ image_url: 'https://img.test/berlin.jpg' });
    const view = renderPage();
    await waitFor(() =>
      expect(document.querySelector('img[src="https://img.test/berlin.jpg"]')).not.toBeNull(),
    );
    state.city = { ...city, image_flagged: true };
    view.rerenderPage();
    expect(document.querySelector('img[src="https://img.test/berlin.jpg"]')).toBeNull();
    expect(state.fetchCityImage).toHaveBeenCalledTimes(1);
  });

  it('renders the not-found stop when there is no such city', () => {
    state.city = null;
    renderPage();
    expect(screen.getByText('City not found')).toBeInTheDocument();
    expect(state.venuesQuery.mock.calls.every(([f]) => f === null)).toBe(true);
    // Idle until the city resolves: never asked for anything but null.
    expect(state.eventsQuery.mock.calls.every(([f]) => f === null)).toBe(true);
  });

  it('leads with a typographic masthead, not a photo hero', () => {
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      description: 'Capital of Germany.',
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };
    renderPage();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Berlin' });
    expect(h1).toBeInTheDocument();
    expect(state.venuesQuery).toHaveBeenCalledWith(
      expect.objectContaining({ cityId: 'c1', countryId: 'co1' }),
    );
    expect(state.eventsQuery).toHaveBeenCalledWith(
      expect.objectContaining({ cityId: 'c1', countryId: 'co1' }),
    );
    // The 58vh photo bed is gone: the title is real text, not an overlay on an
    // <img>. 96.5% of cities had no editorial_hook to put under it and ~6% had
    // no usable photograph at all.
    expect(h1.querySelector('img')).toBeNull();
  });

  it('renders the description once when there is no editorial hook', () => {
    // Without an editorial_hook (96.5% of live cities) the masthead lead falls
    // back to the description — so the About section must not print the same
    // paragraph again one screen below.
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      description: 'Capital of Germany.',
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };
    renderPage();
    expect(screen.getAllByText('Capital of Germany.')).toHaveLength(1);
  });

  it('renders the description in About when the lead used the editorial hook', () => {
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      description: 'Capital of Germany.',
      editorial_hook: 'Where the queer century keeps starting over.',
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };
    renderPage();
    expect(screen.getByText('Where the queer century keeps starting over.')).toBeInTheDocument();
    expect(screen.getAllByText('Capital of Germany.')).toHaveLength(1);
  });

  it('shows the translated description in the reader locale', async () => {
    const { default: i18n } = await import('@/i18n');
    await i18n.changeLanguage('de');
    try {
      state.city = {
        id: 'c1',
        name: 'Berlin',
        slug: 'berlin',
        description: 'Capital of Germany.',
        description_i18n: { de: 'Hauptstadt Deutschlands.' },
        editorial_hook: 'Where the queer century keeps starting over.',
        created_at: '2024-01-01',
        countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
      };
      renderPage();
      expect(screen.getAllByText('Hauptstadt Deutschlands.')).toHaveLength(1);
      expect(screen.queryByText('Capital of Germany.')).not.toBeInTheDocument();
      // The English hook must not lead a German page.
      expect(
        screen.queryByText('Where the queer century keeps starting over.'),
      ).not.toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('carries the save action in the masthead, not at the end of the footer', () => {
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };
    renderPage();
    const save = screen.getByRole('button', { name: 'Save to favorites' });
    // The masthead block precedes every section; the old placement was the
    // last element of the page, after ten footer rails.
    const firstSection = document.querySelector('article section[id]');
    expect(firstSection).not.toBeNull();
    expect(
      save.compareDocumentPosition(firstSection!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('states the safety verdict in the rail once the report has settled', () => {
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };
    renderPage();
    // Labelled as the legal record, not a local safety rating.
    expect(screen.getAllByText(/Legal equality/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Safety')).not.toBeInTheDocument();
    // The tier, not the raw composite — the 0-100 number was retired.
    expect(screen.getAllByText(/equality/i).length).toBeGreaterThan(1);
    expect(screen.queryByText('83/100')).not.toBeInTheDocument();
  });

  it('keeps the task-first layout intact for an authenticated reader', () => {
    state.user = { id: 'user-1' };
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      description: 'Capital of Germany.',
      latitude: 52.52,
      longitude: 13.405,
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };

    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Berlin' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Save to favorites' })).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Overview' })).toBeInTheDocument();
  });

  it('keeps full long copy accessible in About while the opening stays short', () => {
    const description = `A short introduction. ${'Detailed local context. '.repeat(30)}`;
    state.city = {
      id: 'c1',
      name: 'Berlin',
      slug: 'berlin',
      description,
      created_at: '2024-01-01',
      countries: { id: 'co1', slug: 'germany', name: 'Germany', equality_score: 83 },
    };
    const { container } = renderPage();
    expect(container.querySelector('article header')).toHaveTextContent('A short introduction.');
    expect(container.querySelector('article header')).not.toHaveTextContent(
      'Detailed local context.',
    );
    expect(container.querySelector('#overview-detail')).toHaveTextContent(description.trim());
    expect(screen.getByRole('link', { name: 'All cities' })).toHaveAttribute('href', '/cities');
    expect(screen.getByRole('link', { name: /More in/ })).toHaveAttribute(
      'href',
      '/country/germany',
    );
    expect(screen.queryByText('Riding on?')).not.toBeInTheDocument();
  });
});
