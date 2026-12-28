import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { BoundaryReviewEvidence, CityBoundaryReviewContext } from '../CityBoundaryReviewContext';
import { isCityBoundaryReview } from '../cityBoundaryReview';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: { rpc } }));

const relevant = {
  id: 'public-city-case',
  queue_type: 'general-review',
  content_type: 'city',
  entity_table: 'cities',
  meta: {
    review_type: 'city_link_conflict',
    details: { reason: 'city region boundary', restricted: false },
  },
} as unknown as ReviewItem;

describe('city boundary review context', () => {
  it('distinguishes near-edge uncertainty from verified identity; never suggests resolving the Gersau error', () => {
    render(
      <BoundaryReviewEvidence
        data={{
          assessment: 'near_generalized_boundary',
          source: 'natural_earth',
          source_version: 'v5.1.2',
          edge_distance_m: 100,
          reference_name: 'swisstopo — official municipal boundaries',
          reference_url: 'https://docs.geo.admin.ch/access-data/identify-features.html',
        }}
      />,
    );
    expect(screen.getByText(/genuinely misplaced point/)).toBeInTheDocument();
    expect(screen.getByText(/does not resolve the finding/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /swisstopo/ })).toHaveAttribute(
      'href',
      'https://docs.geo.admin.ch/access-data/identify-features.html',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
  it('retains deeper disagreements and does not accept an arbitrary external URL', () => {
    render(
      <BoundaryReviewEvidence
        data={{
          assessment: 'interior_disagreement',
          source: 'natural_earth',
          source_version: 'v5.1.2',
          edge_distance_m: 4700,
          reference_name: 'unsafe source',
          reference_url: 'https://example.invalid/',
        }}
      />,
    );
    expect(screen.getByText(/Farther inside/)).toBeInTheDocument();
    expect(screen.getByText(/do not treat this as official/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
  it('requests only the exact review ID and never a location or member list', async () => {
    rpc.mockReturnValue({
      abortSignal: () =>
        Promise.resolve({ data: { assessment: 'near_generalized_boundary' }, error: null }),
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CityBoundaryReviewContext item={relevant} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByText(/Near a generalized boundary/)).toBeInTheDocument(),
    );
    expect(rpc).toHaveBeenCalledExactlyOnceWith('get_city_boundary_review_context', {
      p_review_id: 'public-city-case',
    });
    rpc.mockClear();
    render(
      <QueryClientProvider client={client}>
        <CityBoundaryReviewContext
          item={{
            ...relevant,
            meta: {
              ...relevant.meta,
              details: { reason: 'city region boundary', restricted: true },
            },
          }}
        />
      </QueryClientProvider>,
    );
    expect(rpc).not.toHaveBeenCalled();
  });
  it('loads only exact city boundary findings, never grouped/private/venue issues', () => {
    expect(isCityBoundaryReview(relevant)).toBe(true);
    expect(isCityBoundaryReview({ ...relevant, content_type: 'venue' })).toBe(false);
    expect(
      isCityBoundaryReview({
        ...relevant,
        meta: { ...relevant.meta, details: { reason: 'city country boundary', restricted: true } },
      }),
    ).toBe(false);
    expect(
      isCityBoundaryReview({
        ...relevant,
        meta: {
          ...relevant.meta,
          details: { reason: 'city country boundary', restricted: false, member_count: 2 },
        },
      }),
    ).toBe(false);
    expect(
      isCityBoundaryReview({
        ...relevant,
        meta: { ...relevant.meta, details: { reason: 'region conflict', restricted: false } },
      }),
    ).toBe(false);
  });
});
