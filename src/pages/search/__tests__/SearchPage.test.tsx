/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/test-utils';
import type { SearchResult } from '@/hooks/useSearch';

const calls: { query: string; options: Record<string, unknown> }[] = [];
const hit: SearchResult = {
  objectID: '00000000-0000-0000-0000-000000000001',
  type: 'venue',
  title: 'Sauna Mitte',
  description: 'A sauna in Berlin',
  location: 'Berlin, DE',
  category: 'sauna',
  _highlight: { title: '\u0001Sauna\u0002 Mitte', snippet: 'A \u0001sauna\u0002 in Berlin' },
  _source: 'typesense',
};
let flat = {
  results: [hit],
  facets: {
    type: { venue: 12, event: 3, news: 0 },
    city: { Berlin: 10, Hamburg: 2 },
    tags: { darkroom: 4 },
  },
  facetStats: null as null | { price?: { min: number; max: number } },
  loading: false,
  totalHits: 15,
  cityFilter: null as string | null,
  error: null,
  errorKind: null,
  tooShort: false,
  resultsKey: 'k',
  refetch: vi.fn(),
};

vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/hooks/useSearchActions', () => ({
  useTrackClick: () => vi.fn(),
  useFeedbackVote: () => vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/components/trips/QuietAddToTripButton', () => ({ QuietAddToTripButton: () => null }));
vi.mock('@/hooks/useTopicClusters', () => ({
  useTopicClusters: () => ({ clusters: [], loading: false }),
}));
vi.mock('@/hooks/useSearch', () => ({
  useSearch: (
    query: string,
    _f: unknown,
    _p: unknown,
    _s: unknown,
    _i: unknown,
    options: Record<string, unknown>,
  ) => {
    calls.push({ query, options });
    return { ...flat, resultsKey: `k-${query}` };
  },
  useSearchOverview: () => ({
    groups: [],
    supported: false,
    failedTypes: [],
    pendingTypes: [],
    facets: {},
    totalHits: 0,
    loading: false,
    error: null,
    errorKind: null,
    refetch: vi.fn(),
  }),
  toWorkerFilters: () => ({}),
}));

import SearchPage from '../SearchPage';

function Location() {
  return <output data-testid="loc">{useLocation().search}</output>;
}

function renderAt(route: string) {
  return renderWithProviders(
    <>
      <SearchPage />
      <Location />
    </>,
    { route },
  );
}

describe('SearchPage', () => {
  beforeEach(() => {
    calls.length = 0;
    flat = { ...flat, results: [hit], totalHits: 15, facetStats: null };
  });

  it('renders highlighted hits with the count', () => {
    renderAt('/search?q=sauna&types=venue');
    expect(document.getElementById('search-count')?.textContent).toContain('results for');
    const marks = [...document.querySelectorAll('article mark')].map((m) => m.textContent);
    expect(marks).toContain('Sauna');
    expect(screen.getByRole('link', { name: 'Sauna Mitte' })).toBeInTheDocument();
  });

  it('searches as the reader types, and only counts the settled query as a search', () => {
    vi.useFakeTimers();
    try {
      renderAt('/search?q=sauna&types=venue');
      expect(calls.at(-1)).toMatchObject({
        query: 'sauna',
        options: { count: true, keepPrevious: true },
      });
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'sauna be' } });
      // Results follow the input immediately, but this is not yet a search.
      expect(calls.at(-1)).toMatchObject({ query: 'sauna be', options: { count: false } });
      expect(screen.getByTestId('loc').textContent).toContain('q=sauna&');
      act(() => vi.advanceTimersByTime(900));
      expect(screen.getByTestId('loc').textContent).toContain('q=sauna+be');
      expect(calls.at(-1)).toMatchObject({ query: 'sauna be', options: { count: true } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides scope chips Typesense counted as empty, and filters by facet values', () => {
    renderAt('/search?q=sauna');
    const scopes = screen.getByRole('group', { name: 'Search scope' });
    expect(within(scopes).getByRole('button', { name: /Venues/ })).toBeInTheDocument();
    expect(within(scopes).queryByRole('button', { name: /News/ })).toBeNull();

    fireEvent.click(screen.getAllByLabelText(/darkroom/i)[0]);
    expect(screen.getByTestId('loc').textContent).toContain('tags=darkroom');
  });

  it('keeps the view in the URL', () => {
    renderAt('/search?q=sauna&types=venue');
    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(screen.getByTestId('loc').textContent).toContain('view=grid');
    expect(document.querySelector('article')?.className).toContain('flex-col');
  });

  it('bounds the price slider by the result set', () => {
    flat = { ...flat, facetStats: { price: { min: 12, max: 340 } } };
    renderAt('/search?q=leather&types=marketplace');
    const thumbs = screen.getAllByRole('slider');
    expect(thumbs[0]).toHaveAttribute('aria-valuemin', '12');
    expect(thumbs[0]).toHaveAttribute('aria-valuemax', '340');
  });

  it('shows the zero state with no results', () => {
    flat = { ...flat, results: [], totalHits: 0 };
    renderAt('/search?q=zzzz&types=venue');
    expect(screen.getByText(/No results/)).toBeInTheDocument();
    expect(document.querySelector('article')).toBeNull();
  });
});
