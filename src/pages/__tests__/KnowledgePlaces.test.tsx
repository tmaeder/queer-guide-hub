import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import KnowledgePlaces from '../KnowledgePlaces';
import {
  useKnowledgePlaces,
  useKnowledgeCountries,
  groupKnowledgePlaces,
  type KnowledgePlacesData,
} from '@/hooks/useKnowledgePlaces';

vi.mock('@/hooks/useKnowledgePlaces', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useKnowledgePlaces')>()),
  useKnowledgePlaces: vi.fn(),
  useKnowledgeCountries: vi.fn(),
}));
vi.mock('@/hooks/useKnowledgePlacePhotos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useKnowledgePlacePhotos')>()),
  useKnowledgePlacePhotos: () => ({ data: [], isPending: false }),
}));
vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
const data: KnowledgePlacesData = {
  countries: [
    {
      id: 'ch',
      name: 'Switzerland',
      slug: 'switzerland',
      continents: { code: 'EU', name: 'Europe' },
    },
    { id: 'is', name: 'Iceland', slug: 'iceland', continents: { code: 'EU', name: 'Europe' } },
  ],
  cities: [
    { id: 'zh', name: 'Zürich', slug: 'zurich', country_id: 'ch' },
    { id: 'be', name: 'Bern', slug: 'bern', country_id: 'ch' },
  ],
  villages: [{ id: 'n', name: 'Niederdorf', slug: 'niederdorf', country_id: 'ch', city_id: 'zh' }],
};
const refetch = vi.fn();
const i18n = createInstance();
void i18n.init({ lng: 'en', resources: { en: { translation: en } }, initAsync: false });
function show(path = '/knowledge/places') {
  function Location() {
    return <span aria-label="URL">{useLocation().pathname + useLocation().search}</span>;
  }
  return render(
    <MemoryRouter initialEntries={[path]}>
      <I18nextProvider i18n={i18n}>
        <KnowledgePlaces />
      </I18nextProvider>
      <Location />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.mocked(useKnowledgeCountries).mockReturnValue({ data: undefined } as ReturnType<
    typeof useKnowledgeCountries
  >);
  vi.mocked(useKnowledgePlaces).mockReturnValue({
    data,
    isPending: false,
    isError: false,
    refetch,
  } as unknown as ReturnType<typeof useKnowledgePlaces>);
});

describe('Knowledge places hierarchy', () => {
  it('retains empty countries and nests villages under their city', () => {
    const groups = groupKnowledgePlaces(data, '', 'en');
    expect(groups.map((g) => g.place.name)).toEqual(['Iceland', 'Switzerland']);
    expect(groups[1].cities.map((c) => c.place.name)).toEqual(['Bern', 'Zürich']);
    expect(groups[1].cities[1].villages[0].name).toBe('Niederdorf');
  });
  it('keeps parent context for village matches and searches accents', () => {
    expect(groupKnowledgePlaces(data, 'niederdorf', 'en')[0].cities.map((c) => c.place.id)).toEqual(
      ['zh'],
    );
    expect(groupKnowledgePlaces(data, 'zurich', 'en')[0].cities[0].villages).toHaveLength(1);
    expect(groupKnowledgePlaces(data, 'switzerland', 'en')[0].cities).toHaveLength(2);
    expect(groupKnowledgePlaces(data, 'nothing', 'en')).toEqual([]);
  });
  it('keeps records without accessible parents visible', () => {
    const groups = groupKnowledgePlaces(
      {
        ...data,
        cities: [],
        villages: [...data.villages, { id: 'orphan', name: 'Village', slug: '', country_id: null }],
      },
      '',
      'en',
    );
    expect(groups.find((g) => g.place.id === 'ch')?.villages).toHaveLength(1);
    expect(groups.find((g) => g.place.id === 'unassigned')?.villages).toHaveLength(1);
  });
});

describe('Knowledge places page', () => {
  it('shows the magazine from country data while complete city counts are still loading', () => {
    vi.mocked(useKnowledgePlaces).mockReturnValue({ isPending: true, isError: false } as ReturnType<
      typeof useKnowledgePlaces
    >);
    vi.mocked(useKnowledgeCountries).mockReturnValue({ data: data.countries } as ReturnType<
      typeof useKnowledgeCountries
    >);
    const view = show();
    expect(screen.getByRole('region', { name: 'Featured places' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Switzerland: Country guide' })).toHaveAttribute(
      'href',
      '/country/switzerland',
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByText('Cities: 0')).not.toBeInTheDocument();
    view.unmount();
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      isPending: false,
      isError: true,
      refetch,
    } as unknown as ReturnType<typeof useKnowledgePlaces>);
    show();
    expect(screen.getByRole('region', { name: 'Featured places' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Places could not be loaded.');
  });
  it('expands complete continent chapters and searches countries beyond their initial previews', () => {
    const extra = Array.from({ length: 6 }, (_, index) => ({
      id: `eu-${index}`,
      name: `Country ${index}`,
      slug: `country-${index}`,
      continents: { code: 'EU', name: 'Europe' },
    }));
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      data: { ...data, countries: [...data.countries, ...extra] },
      isPending: false,
      isError: false,
    } as ReturnType<typeof useKnowledgePlaces>);
    show();
    const index = screen.getByRole('complementary', { name: 'Country index' });
    const chapter = within(index).getByRole('region', { name: 'Europe' });
    expect(within(chapter).getAllByTestId('country-tile')).toHaveLength(4);
    const expand = within(chapter).getByRole('button', { name: 'Show all 8 countries' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(expand);
    expect(within(chapter).getAllByTestId('country-tile')).toHaveLength(8);
    expect(
      within(chapter)
        .getAllByTestId('country-tile')
        .map((tile) => within(tile).getByRole('button').getAttribute('aria-label')),
    ).toEqual([
      'Country 0',
      'Country 1',
      'Country 2',
      'Country 3',
      'Country 4',
      'Country 5',
      'Iceland',
      'Switzerland',
    ]);
    fireEvent.click(within(chapter).getByRole('button', { name: 'Show fewer' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter countries' }), {
      target: { value: 'Country 5' },
    });
    expect(within(index).getByRole('button', { name: 'Country 5' })).toBeInTheDocument();
    expect(within(index).getAllByTestId('country-tile')).toHaveLength(1);
  });
  it('opens with credited magazine features and a complete unselected country index', () => {
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      data: {
        ...data,
        countries: [
          ...data.countries,
          {
            id: 'de',
            name: 'Germany',
            slug: 'germany',
            image_url: 'https://img.queer.guide/germany.jpg',
            image_metadata: {
              alt: 'Berlin Pride',
              photographer: 'Lucas Werkmeister',
              license: 'CC BY 4.0',
              photographer_url: 'https://commons.wikimedia.org/wiki/File:Berlin.jpg',
            },
          },
          { id: 'mx', name: 'Mexico', slug: 'mexico' },
        ],
      },
      isPending: false,
      isError: false,
    } as ReturnType<typeof useKnowledgePlaces>);
    show('/de/knowledge/places');
    const magazine = screen.getByRole('region', { name: 'Featured places' });
    expect(within(magazine).getAllByTestId('places-feature')).toHaveLength(3);
    expect(within(magazine).getByRole('link', { name: 'Germany: Country guide' })).toHaveAttribute(
      'href',
      '/de/country/germany',
    );
    expect(within(magazine).getByRole('img', { name: 'Berlin Pride' })).toHaveAttribute(
      'referrerpolicy',
      'no-referrer',
    );
    const credit = within(magazine).getByRole('link', { name: 'Lucas Werkmeister · CC BY 4.0' });
    expect(credit).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Berlin.jpg');
    expect(credit.closest('figure')).not.toBeNull();
    expect(credit.closest('a')?.querySelector('a')).toBeNull();
    const index = screen.getByRole('complementary', { name: 'Country index' });
    expect(within(index).getAllByRole('button')).toHaveLength(4);
    expect(index.querySelector('[aria-current]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Country guide' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse all places' })).toHaveAttribute(
      'href',
      '/de/knowledge/places#places-directory',
    );
    fireEvent.click(within(index).getByRole('button', { name: 'Iceland' }));
    expect(screen.queryByRole('region', { name: 'Featured places' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Iceland', level: 2 })).toBeInTheDocument();
    expect(screen.getByLabelText('URL')).toHaveTextContent('country=iceland');
  });
  it('provides active localized navigation, URL search, hierarchy counts and detail links', () => {
    show('/de/knowledge/places?keep=1');
    const nav = screen.getByRole('navigation', { name: 'Knowledge sections' });
    expect(within(nav).getByRole('link', { name: 'Places' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Countries: 2.*Cities: 2.*Villages: 1/);
    fireEvent.change(screen.getByRole('searchbox', { name: en.knowledge.places.search }), {
      target: { value: 'Niederdorf' },
    });
    expect(screen.getByLabelText('URL')).toHaveTextContent('keep=1&q=Niederdorf');
    expect(screen.getByRole('link', { name: 'Country guide' })).toHaveAttribute(
      'href',
      '/de/country/switzerland',
    );
    expect(screen.getByRole('link', { name: 'Zürich' })).toHaveAttribute('href', '/de/city/zurich');
    expect(screen.getAllByRole('link', { name: 'Niederdorf' })[0]).toHaveAttribute(
      'href',
      '/de/villages/niederdorf',
    );
    expect(screen.queryByRole('link', { name: 'Bern' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: en.knowledge.places.search }), {
      target: { value: 'missing' },
    });
    expect(screen.getByText('No places match your search.')).toBeInTheDocument();
  });
  it('renders loading and retry states without losing navigation', () => {
    vi.mocked(useKnowledgePlaces).mockReturnValue({ isPending: true } as ReturnType<
      typeof useKnowledgePlaces
    >);
    const view = show();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    view.unmount();
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      isPending: false,
      isError: true,
      refetch,
    } as unknown as ReturnType<typeof useKnowledgePlaces>);
    show();
    expect(screen.getByRole('alert')).toHaveTextContent('Places could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }));
    expect(refetch).toHaveBeenCalled();
  });
  it('makes city rows beyond the rendering batch reachable', () => {
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      data: {
        ...data,
        cities: Array.from({ length: 102 }, (_, i) => ({
          id: `city-${i}`,
          name: `City ${String(i).padStart(3, '0')}`,
          slug: `city-${i}`,
          country_id: 'ch',
        })),
      },
      isPending: false,
      isError: false,
    } as ReturnType<typeof useKnowledgePlaces>);
    show('/knowledge/places?q=Switzerland');
    expect(screen.queryByRole('link', { name: 'City 101' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Show more cities/ }));
    expect(screen.queryByRole('link', { name: 'City 101' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Show more cities/ }));
    expect(screen.getByRole('link', { name: 'City 101' })).toBeInTheDocument();
  });
  it('switches countries through index and mobile selector with shareable URLs', () => {
    show('/knowledge/places?country=switzerland');
    const index = screen.getByRole('complementary', { name: 'Country index' });
    expect(within(index).getByRole('button', { name: 'Switzerland' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter countries' }), {
      target: { value: 'ice' },
    });
    expect(within(index).queryByRole('button', { name: 'Switzerland' })).not.toBeInTheDocument();
    fireEvent.click(within(index).getByRole('button', { name: 'Iceland' }));
    expect(screen.getByRole('heading', { name: 'Iceland', level: 2 })).toBeInTheDocument();
    expect(screen.getByText('No cities recorded for this country yet.')).toBeInTheDocument();
    expect(screen.getByLabelText('URL')).toHaveTextContent('country=iceland');
    fireEvent.change(screen.getByRole('combobox', { name: 'Choose a country' }), {
      target: { value: 'switzerland' },
    });
    expect(screen.getByRole('heading', { name: 'Switzerland', level: 2 })).toBeInTheDocument();
    expect(screen.getByLabelText('URL')).toHaveTextContent('country=switzerland');
  });
  it('filters continents and clears geographic scope for a global search', () => {
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      data: {
        ...data,
        countries: [
          ...data.countries,
          {
            id: 'us',
            name: 'United States',
            slug: 'united-states',
            continents: { code: 'NA', name: 'North America' },
          },
        ],
        cities: [
          ...data.cities,
          { id: 'ny', name: 'New York', slug: 'new-york', country_id: 'us' },
        ],
      },
      isPending: false,
      isError: false,
    } as ReturnType<typeof useKnowledgePlaces>);
    show('/knowledge/places?country=switzerland&keep=1');
    const filters = screen.getByRole('navigation', { name: 'Filter by continent' });
    fireEvent.click(within(filters).getByRole('button', { name: 'North America' }));
    expect(screen.getByLabelText('URL')).toHaveTextContent('continent=NA');
    expect(screen.getByRole('button', { name: /^United States$/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New York' })).not.toBeInTheDocument();
    expect(within(filters).getByRole('button', { name: 'North America' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Countries: 1.*Cities: 1.*Villages: 0/);
    fireEvent.change(screen.getByRole('searchbox', { name: en.knowledge.places.search }), {
      target: { value: 'Zürich' },
    });
    expect(screen.getByLabelText('URL')).not.toHaveTextContent('continent=');
    expect(screen.getByLabelText('URL')).toHaveTextContent('keep=1');
    expect(screen.getByRole('heading', { name: 'Switzerland', level: 2 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zürich' })).toBeInTheDocument();
  });
  it('expands village highlights without hiding their parent context', () => {
    vi.mocked(useKnowledgePlaces).mockReturnValue({
      data: {
        ...data,
        villages: Array.from({ length: 8 }, (_, i) => ({
          id: `v${i}`,
          name: `Village ${i}`,
          slug: `village-${i}`,
          country_id: 'ch',
          city_id: 'zh',
        })),
      },
      isPending: false,
      isError: false,
    } as ReturnType<typeof useKnowledgePlaces>);
    show('/knowledge/places?country=switzerland');
    const villages = screen.getByRole('region', { name: 'Queer villages' });
    expect(within(villages).queryByRole('link', { name: 'Village 7' })).not.toBeInTheDocument();
    fireEvent.click(within(villages).getByRole('button', { name: 'View all villages' }));
    expect(within(villages).getByRole('link', { name: 'Village 7' })).toHaveAttribute(
      'href',
      '/villages/village-7',
    );
    expect(within(villages).getAllByText('Zürich')).toHaveLength(8);
  });
});
