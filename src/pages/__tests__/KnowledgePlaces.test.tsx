import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import KnowledgePlaces, { groupKnowledgePlaces } from '../KnowledgePlaces';
import { useKnowledgePlaces, type KnowledgePlacesData } from '@/hooks/useKnowledgePlaces';

vi.mock('@/hooks/useKnowledgePlaces', () => ({ useKnowledgePlaces: vi.fn() }));
vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
const data: KnowledgePlacesData = {
  countries: [
    { id: 'ch', name: 'Switzerland', slug: 'switzerland' },
    { id: 'is', name: 'Iceland', slug: 'iceland' },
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
  it('provides active localized navigation, URL search, hierarchy counts and detail links', () => {
    show('/de/knowledge/places?keep=1');
    const nav = screen.getByRole('navigation', { name: 'Knowledge sections' });
    expect(within(nav).getByRole('link', { name: 'Places' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('status')).toHaveTextContent('Countries: 2 · Cities: 2 · Villages: 1');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Niederdorf' } });
    expect(screen.getByLabelText('URL')).toHaveTextContent('keep=1&q=Niederdorf');
    expect(screen.getByRole('link', { name: 'Switzerland' })).toHaveAttribute(
      'href',
      '/de/country/switzerland',
    );
    expect(screen.getByRole('link', { name: 'Zürich' })).toHaveAttribute('href', '/de/city/zurich');
    expect(screen.getByRole('link', { name: 'Niederdorf' })).toHaveAttribute(
      'href',
      '/de/villages/niederdorf',
    );
    expect(screen.queryByRole('link', { name: 'Bern' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } });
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
    fireEvent.click(screen.getByRole('button', { name: 'Show more cities' }));
    expect(screen.getByRole('link', { name: 'City 101' })).toBeInTheDocument();
  });
});
