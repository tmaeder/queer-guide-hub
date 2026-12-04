/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const state = vi.hoisted(() => ({ country: null as unknown, cities: [] as unknown[] }));
const milestones = vi.hoisted(() => ({ data: [] as unknown[] }));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, session: null, loading: false }),
}));
vi.mock('@/hooks/useTrackEvent', () => ({ useTrackEvent: () => ({ track: vi.fn() }) }));
vi.mock('@/hooks/useTrackView', () => ({ useTrackView: () => {} }));
vi.mock('@/hooks/useSlugRedirect', () => ({ useSlugRedirect: () => null }));
vi.mock('@/hooks/useWorldBankData', () => ({ useWorldBankData: () => ({ hasData: false }) }));
vi.mock('@/hooks/useSDGData', () => ({ useSDGData: () => ({ hasData: false }) }));
vi.mock('@/hooks/usePlaces', () => ({
  useOptimizedCountry: () => ({ country: state.country, loading: false, refetch: vi.fn() }),
  useOptimizedCities: () => ({ cities: state.cities, loading: false }),
}));
vi.mock('@/hooks/useVenues', () => ({
  useVenuesQuery: () => ({ venues: [], loading: false, isFetching: false, error: null }),
}));
vi.mock('@/hooks/useEvents', () => ({
  useEventsQuery: () => ({ events: [], loading: false, isFetching: false, error: null }),
}));
vi.mock('@/hooks/useNews', () => ({
  useNewsArticles: () => ({ articles: [], loading: false, error: null, refetch: vi.fn() }),
  incrementArticleViews: vi.fn(),
}));
vi.mock('@/hooks/useMilestones', () => ({
  useMilestonesForCountry: () => ({ data: milestones.data }),
}));
vi.mock('@/components/geo/CountryMap', () => ({ CountryMap: () => <div data-testid="map" /> }));
// maplibre's worker URL is not resolvable under vitest.
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => <div data-testid="map" /> }));
vi.mock('@/components/admin/AdminEditButton', () => ({ AdminEditButton: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));
vi.mock('@/components/trips/PlanTripFromHereButton', () => ({
  PlanTripFromHereButton: (p: {
    label: string;
    initialGeo?: {
      cityId: string;
      cityName: string;
      countryId: string;
      countryName: string;
      countryCode: string | null;
      timezone: string | null;
    } | null;
  }) => (
    <button type="button" data-trip-seed={p.initialGeo ? JSON.stringify(p.initialGeo) : undefined}>
      {p.label}
    </button>
  ),
}));
vi.mock('@/components/trips/TripCoveringBanner', () => ({ TripCoveringBanner: () => null }));
vi.mock('@/components/discovery/SimilarItems', () => ({ SimilarItems: () => null }));
vi.mock('@/components/discovery/PersonalitiesForEntity', () => ({
  PersonalitiesForEntity: () => null,
}));
vi.mock('@/components/travel/TravelDealsSection', () => ({ TravelDealsSection: () => null }));
vi.mock('@/components/activities/ActivitiesWidget', () => ({ ActivitiesWidget: () => null }));

import CountryDetail from '../CountryDetail';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter initialEntries={['/country/germany']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/country/:slug" element={<CountryDetail />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const germany = {
  id: 'co1',
  name: 'Germany',
  slug: 'germany',
  code: 'DE',
  capital: 'Berlin',
  population: 84_000_000,
  equality_score: 83,
  description: 'Federal republic in central Europe.',
  created_at: '2024-01-01',
};

describe('CountryDetail', () => {
  beforeEach(() => {
    state.country = germany;
    state.cities = [];
    milestones.data = [];
    window.history.replaceState(null, '', '/');
  });

  it('shows cities before travel and rights, with facts visible while options are collapsed', async () => {
    state.country = { ...germany, government_type: 'A lengthy government description' };
    state.cities = [
      { id: 'berlin', name: 'Berlin', slug: 'berlin' },
      { id: 'hamburg', name: 'Hamburg', slug: 'hamburg' },
      { id: 'munich', name: 'Munich', slug: 'munich' },
      { id: 'cologne', name: 'Cologne', slug: 'cologne' },
    ];
    const { container } = renderPage();
    expect(
      [...container.querySelectorAll('article section[id]')].map((el) => el.id).slice(0, 3),
    ).toEqual(['cities', 'travel', 'rights']);
    // City discovery stays in one section, preserving the ranked order.
    expect(screen.getAllByRole('link', { name: /Berlin/ })).toHaveLength(1);
    const cities = container.querySelector('#cities') as HTMLElement;
    expect(within(cities).getByText('Berlin')).toBeInTheDocument();
    expect(within(cities).getByText('Cologne')).toBeInTheDocument();
    expect(within(cities).getByRole('link', { name: /Berlin/ })).toHaveAttribute(
      'href',
      '/city/berlin',
    );
    const navigation = screen.getByRole('navigation', { name: 'Sections' });
    const overview = screen.getByRole('region', { name: 'Overview' });
    expect(
      navigation.compareDocumentPosition(overview) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText('Capital')).toBeVisible();
    const travel = container.querySelector('#travel-detail');
    expect(travel).not.toBeVisible();
    expect(screen.getByText('A lengthy government description')).not.toBeVisible();
    const toggle = container.querySelector(
      'button[aria-controls="travel-detail"]',
    ) as HTMLButtonElement;
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(travel).toBeVisible();
    expect(screen.getByText('A lengthy government description')).toBeVisible();
    expect(screen.queryByText('LGBTI rights overview')).not.toBeInTheDocument();
  });

  it('retains one overview map and visible travel essentials when there are no listed cities', () => {
    state.country = { ...germany, latitude: 52.5, longitude: 13.4 };
    const { container } = renderPage();
    expect(container.querySelector('#cities')).toBeNull();
    expect(screen.getAllByTestId('map')).toHaveLength(1);
    expect(
      within(screen.getByRole('region', { name: 'Overview' })).getByTestId('map'),
    ).toBeVisible();
    expect(screen.getByText('Capital')).toBeVisible();
  });

  it('keeps a visible photo album after travel, excluding duplicate and flagged photos', async () => {
    state.country = { ...germany, image_url: 'https://img.queer.guide/germany.jpg' };
    state.cities = [
      { id: 'c1', name: 'Berlin', slug: 'berlin', image_url: 'https://img.queer.guide/berlin.jpg' },
      {
        id: 'c2',
        name: 'Duplicate',
        slug: 'duplicate',
        image_url: 'https://img.queer.guide/germany.jpg',
      },
      {
        id: 'c3',
        name: 'Flagged',
        slug: 'flagged',
        image_url: 'https://img.queer.guide/flagged.jpg',
        image_flagged: true,
      },
      { id: 'c4', name: 'Leipzig', slug: 'leipzig' },
    ];
    const { container } = renderPage();
    const album = container.querySelector('#photos')!;
    expect(album).toBeVisible();
    expect(album.querySelectorAll('button')).toHaveLength(2);
    expect(
      [...container.querySelectorAll('article section[id]')].map((el) => el.id).slice(0, 4),
    ).toEqual(['cities', 'travel', 'photos', 'rights']);
    await userEvent.click(album.querySelector('button')!);
    expect(screen.getByRole('dialog', { name: 'Germany' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps warnings before city discovery for a criminalising destination', () => {
    state.country = {
      ...germany,
      lgbti_criminalization: { legal: false, penalty: 'Life imprisonment' },
    };
    state.cities = [{ id: 'c1', name: 'A city', slug: 'a-city' }];
    const { container } = renderPage();
    const warning = screen.getByText(/Travel Warning/);
    const cities = container.querySelector('#cities')!;
    expect(warning.compareDocumentPosition(cities) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders the not-found stop when there is no such country', () => {
    state.country = null;
    renderPage();
    expect(screen.getByText('Country not found')).toBeInTheDocument();
  });

  it('leads with a typographic masthead', () => {
    state.country = germany;
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: /Germany/ })).toBeInTheDocument();
  });

  it('prefills the trip action with the capital city when the country has published cities', () => {
    state.cities = [
      { id: 'hamburg', name: 'Hamburg', slug: 'hamburg', timezone: 'Europe/Berlin' },
      { id: 'berlin', name: 'Berlin', slug: 'berlin', timezone: 'Europe/Berlin' },
    ];
    renderPage();
    const action = screen.getByRole('button', { name: /Plan a trip to/ });
    expect(JSON.parse(action.getAttribute('data-trip-seed') ?? 'null')).toEqual({
      cityId: 'berlin',
      cityName: 'Berlin',
      countryId: 'co1',
      countryName: 'Germany',
      countryCode: 'DE',
      timezone: 'Europe/Berlin',
    });
  });

  it('uses the first population-ranked city when the capital is unavailable', () => {
    state.cities = [
      { id: 'hamburg', name: 'Hamburg', slug: 'hamburg', timezone: 'Europe/Berlin' },
      { id: 'munich', name: 'Munich', slug: 'munich', timezone: 'Europe/Berlin' },
    ];
    renderPage();
    const action = screen.getByRole('button', { name: /Plan a trip to/ });
    expect(JSON.parse(action.getAttribute('data-trip-seed') ?? 'null')).toMatchObject({
      cityId: 'hamburg',
      countryId: 'co1',
      countryCode: 'DE',
    });
  });

  it('matches the capital without requiring identical name casing', () => {
    state.cities = [
      { id: 'hamburg', name: 'Hamburg', slug: 'hamburg' },
      { id: 'berlin', name: 'BERLIN', slug: 'berlin' },
    ];
    renderPage();
    const action = screen.getByRole('button', { name: /Plan a trip to/ });
    expect(JSON.parse(action.getAttribute('data-trip-seed') ?? 'null')).toMatchObject({
      cityId: 'berlin',
      countryId: 'co1',
    });
  });

  it('keeps the neutral travel fallback when the country has no published city', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /Plan a trip to/ })).not.toHaveAttribute(
      'data-trip-seed',
    );
  });

  it('keeps the criminalisation banner INSIDE the page container', () => {
    // It used to render as a sibling of the layout, i.e. outside
    // PageContainer, so it ignored the site gutter.
    state.country = {
      ...germany,
      name: 'Uganda',
      slug: 'uganda',
      lgbti_criminalization: { legal: false, penalty: 'Life imprisonment' },
    };
    const { container } = renderPage();
    const banner = screen.getByText(/Travel Warning/);
    const page = container.querySelector('article');
    expect(page).not.toBeNull();
    expect(page?.contains(banner)).toBe(true);
  });

  it('does not render the legal record when the country has no dated milestones', () => {
    // Module 12 is this type's OWNER module, but rule 2 still applies: an
    // empty history is a shorter page, not an empty frame.
    state.country = germany;
    renderPage();
    expect(screen.queryByText('Legal record')).not.toBeInTheDocument();
  });

  it('renders the legal record inside #rights, keeping the #history deep-link target', () => {
    // The record is a sub-block of rights, not its own section — but old
    // `#history` links must still land, so the wrapper carries the id.
    milestones.data = [
      { id: 'm1', date: '2017-10-01', title: 'Marriage equality', category: 'legal' },
    ];
    const { container } = renderPage();
    const history = container.querySelector('#history');
    expect(history).not.toBeNull();
    expect(container.querySelector('section#rights')?.contains(history)).toBe(true);
    // And it is no longer a station on the route rail.
    expect(container.querySelector('section#history')).toBeNull();
    milestones.data = [];
  });

  it('renders the merged fact sheet once — capital appears exactly once', () => {
    // FactGrid + CountryPracticalInfo were the same idea twice; the fact
    // sheet is the single surviving fact surface.
    state.country = germany;
    renderPage();
    expect(screen.getAllByText('Capital')).toHaveLength(1);
    expect(screen.getByText('Berlin')).toBeInTheDocument();
    expect(screen.getByText('84.0M')).toBeInTheDocument();
  });

  it('keeps a short city list in its navigable section without repeating it', () => {
    state.country = germany;
    state.cities = [
      { id: 'berlin', name: 'Berlin', slug: 'berlin' },
      { id: 'hamburg', name: 'Hamburg', slug: 'hamburg' },
    ];
    const { container } = renderPage();
    expect(container.querySelector('#cities')).toContainElement(screen.getByText('Hamburg'));
    expect(screen.getAllByRole('link', { name: /Berlin/ })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /More cities/ })).toBeNull();
  });

  it.each([
    { criminalization: null, limit: 9 },
    { criminalization: { legal: false, penalty: 'Life imprisonment' }, limit: 6 },
  ])('preserves the existing $limit city previews in one section', ({ criminalization, limit }) => {
    state.country = { ...germany, lgbti_criminalization: criminalization };
    state.cities = Array.from({ length: 10 }, (_, index) => ({
      id: `city-${index}`,
      name: `City ${index}`,
      slug: `city-${index}`,
    }));
    const { container } = renderPage();
    const cities = container.querySelector('#cities') as HTMLElement;
    const links = within(cities).getAllByRole('link', { name: /City \d/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      Array.from({ length: limit }, (_, index) => `/city/city-${index}`),
    );
  });
});
