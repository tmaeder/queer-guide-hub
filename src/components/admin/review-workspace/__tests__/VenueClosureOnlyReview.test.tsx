import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { VenueClosureOnlyReview } from '../VenueClosureOnlyReview';
import { isVenueClosureOnlyReview, closureDateValue } from '../venueClosureOnly';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'admin' } }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedSupabase: { rpc },
}));
const item = {
  id: 'review',
  queue_type: 'general-review',
  content_type: 'venue',
  entity_table: 'venues',
  entity_id: 'venue',
  meta: {
    review_type: 'city_link_conflict',
    details: { restricted: false, hard_blocker: true, evidence: 'current' },
  },
} as unknown as ReviewItem;
const context = {
  venue_id: 'venue',
  name: 'Existing pub',
  address: 'Example Street 18',
  postal_code: 'X1',
  city: 'Oxford',
  country: 'UK',
  closure_status: 'open',
  updated_at: 'version',
  evidence: 'current',
  snapshot: 'hash',
};
const record = {
  id: 'venue',
  closure_status: 'open',
  safety_gated: false,
  gated_location_private: false,
  category: 'bar',
  duplicate_of_id: null,
  organization_id: null,
  review_status: 'approved',
  seo_indexable: true,
};
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
describe('individual permanent venue closure', () => {
  it('never fetches until explicitly opened and submits exact context with separately confirmed year precision', async () => {
    rpc.mockReset().mockImplementation((name: string) =>
      name === 'get_review_venue_closure_only_context'
        ? { abortSignal: () => Promise.resolve({ data: context, error: null }) }
        : Promise.resolve({
            data: { venue_id: 'venue', closure_status: 'permanently_closed' },
            error: null,
          }),
    );
    render(
      <QueryClientProvider client={client()}>
        <VenueClosureOnlyReview item={item} record={record} recordLoading={false} />
      </QueryClientProvider>,
    );
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Record verified permanent closure' }));
    await screen.findByLabelText('Authoritative closure source URL');
    expect(rpc).toHaveBeenCalledWith('get_review_venue_closure_only_context', {
      p_review_id: 'review',
    });
    fireEvent.change(screen.getByLabelText('Authoritative closure source URL'), {
      target: { value: 'https://example.gov/heritage' },
    });
    fireEvent.change(
      screen.getByLabelText('Evidence of permanent closure at these exact premises'),
      {
        target: {
          value: 'Authority confirms the exact premises permanently closed.',
        },
      },
    );
    fireEvent.change(screen.getByLabelText('Known closing date precision'), {
      target: { value: 'year' },
    });
    fireEvent.change(screen.getByLabelText('Closing year'), {
      target: { value: '2015' },
    });
    const button = screen.getByRole('button', {
      name: 'Mark permanently closed only',
    });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Closing year'), {
      target: { value: '2016' },
    });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Closing year'), {
      target: { value: '2015' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByText(/Geography remains a separate review/)).toBeInTheDocument(),
    );
    expect(rpc).toHaveBeenCalledWith('save_review_venue_closure_only', {
      p_review_id: 'review',
      p_venue_id: 'venue',
      p_expected_evidence: 'current',
      p_expected_updated_at: 'version',
      p_expected_snapshot: 'hash',
      p_source_url: 'https://example.gov/heritage',
      p_source_note: 'Authority confirms the exact premises permanently closed.',
      p_closed_on: '2015-01-01',
      p_closed_on_precision: 'year',
      p_confirmed: true,
    });
  });
  it('rejects group/protected cases and never opens an unavailable server context', async () => {
    expect(
      isVenueClosureOnlyReview({
        ...item,
        meta: {
          ...item.meta,
          details: { restricted: true, hard_blocker: true },
        },
      }),
    ).toBe(false);
    expect(
      isVenueClosureOnlyReview({
        ...item,
        meta: {
          ...item.meta,
          details: { restricted: false, hard_blocker: true, member_ids: [] },
        },
      }),
    ).toBe(false);
    rpc.mockReset().mockReturnValue({
      abortSignal: () => Promise.resolve({ data: null, error: null }),
    });
    render(
      <QueryClientProvider client={client()}>
        <VenueClosureOnlyReview item={item} record={record} recordLoading={false} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Record verified permanent closure' }));
    await screen.findByRole('alert');
    expect(
      screen.queryByRole('button', { name: 'Mark permanently closed only' }),
    ).not.toBeInTheDocument();
  });
  it('shows persisted closure after reload without reoffering the action or fetching a write context', () => {
    rpc.mockReset();
    const closedRecord = {
      ...record,
      closure_status: 'permanently_closed',
      closed_on: '2015-01-01',
      closed_on_precision: 'year',
      seo_indexable: false,
    };
    render(
      <QueryClientProvider client={client()}>
        <VenueClosureOnlyReview item={item} record={closedRecord} recordLoading={false} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Permanently closed · 2015. SEO indexing disabled. Geography remains a separate review.',
    );
    expect(
      screen.queryByRole('button', {
        name: 'Record verified permanent closure',
      }),
    ).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
  it('withholds status and action for stale, missing or protected current records', () => {
    rpc.mockReset();
    const qc = client();
    const view = (nextRecord: Record<string, unknown> | null, loading = false) => (
      <QueryClientProvider client={qc}>
        <VenueClosureOnlyReview item={item} record={nextRecord} recordLoading={loading} />
      </QueryClientProvider>
    );
    const { rerender } = render(view(record, true));
    expect(screen.getByRole('status')).toHaveTextContent('Loading current venue status');
    for (const nextRecord of [
      null,
      { ...record, id: 'previous', closure_status: 'permanently_closed' },
      { ...record, safety_gated: true, closure_status: 'permanently_closed' },
      { ...record, gated_location_private: true },
      { ...record, category: 'cruising' },
    ]) {
      rerender(view(nextRecord));
      expect(screen.queryByText(/Permanently closed ·/)).toBeNull();
      expect(
        screen.queryByRole('button', {
          name: 'Record verified permanent closure',
        }),
      ).toBeNull();
    }
    rerender(view(record));
    expect(screen.getByRole('button', { name: 'Record verified permanent closure' })).toBeEnabled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it('represents only explicitly selected date precision', () => {
    expect(closureDateValue('', '2015')).toBeNull();
    expect(closureDateValue('year', '2015')).toBe('2015-01-01');
    expect(closureDateValue('month', '2015-12')).toBe('2015-12-01');
    expect(closureDateValue('month', '2015-13')).toBeNull();
    expect(closureDateValue('day', '2015-12-30')).toBe('2015-12-30');
  });
});
