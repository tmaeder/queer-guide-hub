/**
 * @vitest-environment jsdom
 */
import '@/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const ed = (id: string, start: string, n: number | null) => ({
  id,
  slug: `ed-${id}`,
  title: `Edition ${id}`,
  start_date: start,
  end_date: start,
  programme_size: n,
  venue_name: null,
});
const row = (id: string, name: string, type: string, start: string, n: number | null) => {
  const next = ed(id, start, n);
  return {
    festival: {
      id,
      name,
      slug: `slug-${id}`,
      festival_type: type,
      description: null,
      website: null,
      city: 'Berlin',
      country: 'Germany',
      editions: [next],
    },
    next,
  };
};

vi.mock('@/components/trips/TripAction', () => ({
  TripAction: () => <button>Add to a trip</button>,
}));
vi.mock('@/components/ui/favorite-button', () => ({
  FavoriteButton: () => <button>Add to favorites</button>,
}));
let extraRows: ReturnType<typeof row>[] = [];
beforeEach(() => {
  extraRows = [];
});

vi.mock('@/hooks/useMeta', () => ({ useMeta: () => undefined }));
vi.mock('@/hooks/useFestivals', () => ({
  useUndatedFestivals: () => ({
    data: [{ ...row('old', 'Between Editions', 'film', '2020-01-01T10:00:00', null).festival }],
    isLoading: false,
    isError: false,
  }),
  useFestivalDirectory: () => ({
    isLoading: false,
    isError: false,
    data: [
      ...extraRows,
      row('1', 'Folsom Europe', 'fetish', '2027-09-09T10:00:00', 9),
      row('2', 'Berlin Pride', 'pride', '2027-07-24T10:00:00', null),
      {
        ...row('3', 'Running Fest', 'festival', '2020-01-01T10:00:00', 4),
        next: {
          ...row('3', 'x', 'festival', '2020-01-01T10:00:00', 4).next,
          end_date: '2099-01-01T10:00:00',
        },
      },
    ],
  }),
}));

import Festivals from '../Festivals';

function mount(path = '/festivals') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Festivals />
    </MemoryRouter>,
  );
}

describe('Festivals hub', () => {
  it('keeps festivals without upcoming dates discoverable without offering past trip dates', async () => {
    mount('/festivals?status=unannounced');
    expect(screen.getByRole('link', { name: 'Between Editions' })).toBeInTheDocument();
    expect(screen.getByText('Latest edition: 2020')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to a trip' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Folsom Europe' })).not.toBeInTheDocument();
  });

  it('applies shared city and overlapping date filters and preserves context in navigation', () => {
    mount('/festivals?cities=Berlin&from=2027-07-01&to=2027-07-31&q=Pride');
    expect(screen.getByRole('link', { name: 'Berlin Pride' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Folsom Europe' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute(
      'href',
      '/events?q=Pride&cities=Berlin&from=2027-07-01&to=2027-07-31',
    );
  });

  it('expands a month without losing the remaining festivals', async () => {
    extraRows = Array.from({ length: 9 }, (_, i) =>
      row(`extra-${i}`, `Extra festival ${i}`, 'festival', '2027-07-20T10:00:00', null),
    );
    mount();
    const july = screen.getByRole('region', { name: 'July 2027' });
    expect(within(july).getAllByRole('link')).toHaveLength(8);
    await userEvent.click(within(july).getByRole('button', { name: 'Show all 10 festivals' }));
    expect(within(july).getAllByRole('link')).toHaveLength(10);
    await userEvent.click(within(july).getByRole('button', { name: 'Show fewer festivals' }));
    expect(within(july).getAllByRole('link')).toHaveLength(8);
  });

  it('connects events, festivals and city discovery', () => {
    mount();
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('href', '/events');
    expect(screen.getByRole('link', { name: 'Festivals' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /City guides/ })).toHaveAttribute('href', '/cities');
    expect(document.getElementById('festivals-now')).toBeInTheDocument();
    expect(document.getElementById('festivals-2027-07')).toBeInTheDocument();
  });

  it('links each brand to its own page', () => {
    mount();
    expect(screen.getByRole('link', { name: 'Folsom Europe' })).toHaveAttribute(
      'href',
      '/festivals/slug-1',
    );
  });

  it('groups by month of the next edition', () => {
    mount();
    expect(screen.getByRole('heading', { name: 'September 2027' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'July 2027' })).toBeInTheDocument();
  });

  it('filters by type', async () => {
    mount();
    // The chip's name carries its count: "Pride 1".
    await userEvent.click(screen.getByRole('button', { name: /^Pride\s*1$/ }));
    expect(screen.queryByRole('link', { name: 'Folsom Europe' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Berlin Pride' })).toBeInTheDocument();
  });

  it('leads with editions that are running today', () => {
    mount();
    expect(screen.getByRole('heading', { name: 'On now' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Running Fest' })).toBeInTheDocument();
  });

  it('searches by name and city, and offers a way back', async () => {
    mount();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search festivals' }), 'folsom');
    expect(screen.getByRole('link', { name: 'Folsom Europe' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Berlin Pride' })).not.toBeInTheDocument();

    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search festivals' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search festivals' }), 'nowhere');
    expect(screen.getByText('No festivals match this search.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('link', { name: 'Berlin Pride' })).toBeInTheDocument();
  });
});
