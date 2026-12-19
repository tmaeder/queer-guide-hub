/**
 * @vitest-environment jsdom
 */
import '@/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

const edition = {
  id: 'e1',
  slug: 'midsumma-2027',
  title: 'Midsumma Festival 2027',
  start_date: '2099-01-17T00:00:00Z',
  end_date: '2099-02-06T00:00:00Z',
  date_status: 'confirmed' as 'confirmed' | 'projected',
  programme_size: 2,
  venue_name: null,
  description: 'First paragraph about this year.\n\nSecond paragraph with the long story.',
  ticket_url: 'https://www.midsumma.org.au/',
  website: null,
};
const festival = {
  id: 'f1',
  name: 'Midsumma Festival',
  slug: 'midsumma',
  festival_type: 'festival',
  description: null,
  website: 'https://midsumma.org.au',
  city: 'Melbourne',
  country: 'AU',
  editions: [edition],
};

vi.mock('@/components/trips/TripAction', () => ({
  TripAction: () => <button>Add to a trip</button>,
}));
vi.mock('@/components/ui/favorite-button', () => ({
  FavoriteButton: () => <button>Add to favorites</button>,
}));
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => undefined }));
vi.mock('@/hooks/useSlugRedirect', () => ({ useSlugRedirect: () => null }));
vi.mock('@/hooks/useFestivals', async () => {
  const actual =
    await vi.importActual<typeof import('@/hooks/useFestivals')>('@/hooks/useFestivals');
  return {
    ...actual,
    useFestival: () => ({ data: festival, isLoading: false }),
    useFestivalDirectory: () => ({ data: [] }),
  };
});
const programmeState = {
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
  data: {
    umbrella: null,
    children: [
      { id: 'c1', slug: 'c1', title: 'Opening party', start_date: '2099-01-17T09:00:00Z' },
      { id: 'c2', slug: 'c2', title: 'Street party', start_date: '2099-01-18T09:00:00Z' },
    ],
  },
};
beforeEach(() => {
  programmeState.isLoading = false;
  programmeState.isError = false;
});
vi.mock('@/hooks/useEventProgramme', () => ({
  useEventProgramme: () => programmeState,
  useFestivalProgrammeCoverage: () => ({
    data: { state: 'partial', checked_at: '2026-12-06T10:00:00Z' },
    isLoading: false,
    isError: false,
  }),
}));

import FestivalDetail from '../FestivalDetail';

function mount() {
  return render(
    <MemoryRouter initialEntries={['/festivals/midsumma']}>
      <Routes>
        <Route path="/festivals/:slug" element={<FestivalDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('FestivalDetail', () => {
  it('caps the preview while linking to the edition programme', () => {
    const previous = programmeState.data.children;
    programmeState.data.children = Array.from({ length: 8 }, (_, i) => ({
      id: `c${i}`,
      slug: `session-${i}`,
      title: `Screening ${i}`,
      start_date: '2099-01-18T09:00:00Z',
    }));
    try {
      mount();
      expect(screen.getByRole('link', { name: /Screening 4/ })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Screening 5/ })).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'View 2099 programme (8 sessions)' }),
      ).toHaveAttribute('href', '/events/midsumma-2027#programme');
      expect(screen.getByText(/Import incomplete/)).toBeInTheDocument();
    } finally {
      programmeState.data.children = previous;
    }
  });

  it('shows loading and failure separately from an empty programme', () => {
    programmeState.isLoading = true;
    const { unmount } = mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading programme');
    expect(screen.queryByText('No programme listed yet.')).not.toBeInTheDocument();
    unmount();
    programmeState.isLoading = false;
    programmeState.isError = true;
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent('Programme could not load');
    expect(screen.getByRole('button', { name: /Retry|Try again/ })).toBeInTheDocument();
    expect(screen.queryByText('No programme listed yet.')).not.toBeInTheDocument();
  });

  it('labels provisional months and disables exports of guessed dates', () => {
    edition.date_status = 'projected';
    try {
      mount();
      expect(screen.getAllByText('Expected January 2099').length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /Add to calendar/ })).toBeDisabled();
      expect(screen.queryByText('Length')).not.toBeInTheDocument();
    } finally {
      edition.date_status = 'confirmed';
    }
  });

  it('connects the festival to trip planning and destination discovery', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Add to a trip' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Melbourne' })).toHaveAttribute(
      'href',
      '/cities?q=Melbourne',
    );
    expect(screen.getByRole('link', { name: 'More events in Melbourne' })).toHaveAttribute(
      'href',
      '/events?cities=Melbourne&from=2099-01-17&to=2099-02-06',
    );
  });

  it('shows one action when Tickets and Website open the same page', () => {
    mount();
    expect(screen.getByRole('link', { name: /Tickets/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Website/ })).not.toBeInTheDocument();
  });

  it('names an Instagram page as Instagram, not as the website', () => {
    const before = festival.website;
    festival.website = 'https://www.instagram.com/midsummafestival/';
    try {
      mount();
      expect(screen.getByRole('link', { name: /Instagram/ })).toHaveAttribute(
        'href',
        'https://www.instagram.com/midsummafestival/',
      );
      expect(screen.queryByRole('link', { name: /Website/ })).not.toBeInTheDocument();
    } finally {
      festival.website = before;
    }
  });

  it('lists the sourced programme and links to the complete edition', () => {
    mount();
    expect(screen.getByRole('link', { name: /Opening party/ })).toHaveAttribute(
      'href',
      '/events/c1',
    );
    expect(screen.getByRole('link', { name: /^2099 edition$/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/events/midsumma-2027#programme'),
    );
    expect(screen.getByText('First paragraph about this year.')).toBeInTheDocument();
    expect(screen.queryByText(/Second paragraph/)).not.toBeInTheDocument();
  });
});
