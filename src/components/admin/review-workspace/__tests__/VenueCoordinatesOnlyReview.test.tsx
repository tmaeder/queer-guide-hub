import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { VenueCoordinatesOnlyReview } from '../VenueCoordinatesOnlyReview';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: { rpc } }));
const item = {
  id: 'review',
  queue_type: 'general-review',
  content_type: 'venue',
  entity_table: 'venues',
  meta: {
    review_type: 'city_link_conflict',
    details: {
      reason: 'distant city',
      restricted: false,
      hard_blocker: true,
      evidence: 'review-evidence',
    },
  },
} as unknown as ReviewItem;
const context = {
  venue_id: 'venue',
  name: 'Public hotel',
  city: 'Playa del Carmen',
  state: 'Quintana Roo',
  country: 'MX',
  address: 'Federal highway km 298',
  latitude: 18.8016859,
  longitude: -89.7426971,
  updated_at: 'timestamp',
  fingerprint: 'fingerprint',
  evidence: 'review-evidence',
};
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

it('requires separate official source URLs and fresh confirmation and sends only bound coordinates', async () => {
  rpc.mockReset().mockImplementation((name: string) =>
    name === 'get_review_venue_coordinates_context'
      ? { abortSignal: () => Promise.resolve({ data: context, error: null }) }
      : Promise.resolve({ data: { venue_id: 'venue' }, error: null }),
  );
  const editing = vi.fn();
  render(
    <QueryClientProvider client={client()}>
      <VenueCoordinatesOnlyReview item={item} onEditingChange={editing} />
    </QueryClientProvider>,
  );
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Correct hotel coordinates only' }));
  await screen.findByLabelText('New latitude');
  expect(rpc).toHaveBeenCalledWith('get_review_venue_coordinates_context', {
    p_review_id: 'review',
  });
  expect(editing).toHaveBeenCalledWith(true);
  fireEvent.change(screen.getByLabelText('New latitude'), { target: { value: '20.679979' } });
  fireEvent.change(screen.getByLabelText('New longitude'), { target: { value: '-87.022125' } });
  fireEvent.change(screen.getByLabelText('Official coordinate source URL'), {
    target: { value: 'https://all.accor.com/hotel/B1T9/index.en.shtml' },
  });
  fireEvent.change(screen.getByLabelText('Official hotel identity/address source URL'), {
    target: { value: 'https://example.org/hotel/address' },
  });
  fireEvent.change(screen.getByLabelText(/Evidence: exact public hotel/), {
    target: { value: 'Official pages establish the exact hotel name, address and point.' },
  });
  const save = screen.getByRole('button', { name: 'Save coordinates only' });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(save).toBeEnabled();
  fireEvent.change(screen.getByLabelText('New latitude'), { target: { value: '91' } });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('New latitude'), { target: { value: '20.679979' } });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByText(/Coordinates saved/)).toBeInTheDocument());
  expect(rpc).toHaveBeenCalledWith('save_review_venue_coordinates', {
    p_review_id: 'review',
    p_venue_id: 'venue',
    p_expected_fingerprint: 'fingerprint',
    p_expected_evidence: 'review-evidence',
    p_expected_updated_at: 'timestamp',
    p_latitude: 20.679979,
    p_longitude: -87.022125,
    p_coordinate_source_url: 'https://all.accor.com/hotel/B1T9/index.en.shtml',
    p_identity_source_url: 'https://example.org/hotel/address',
    p_source_note: 'Official pages establish the exact hotel name, address and point.',
    p_confirmed: true,
  });
  expect(editing).toHaveBeenCalledWith(false);
});

it('does not load restricted or grouped records, and never exposes an unavailable context', async () => {
  rpc.mockReset().mockReturnValue({
    abortSignal: () => Promise.resolve({ data: null, error: null }),
  });
  const { rerender } = render(
    <QueryClientProvider client={client()}>
      <VenueCoordinatesOnlyReview
        item={{
          ...item,
          meta: {
            ...item.meta,
            details: { reason: 'distant city', restricted: true, hard_blocker: true },
          },
        }}
      />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('button', { name: 'Correct hotel coordinates only' })).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
  rerender(
    <QueryClientProvider client={client()}>
      <VenueCoordinatesOnlyReview item={item} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Correct hotel coordinates only' }));
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Save coordinates only' })).toBeNull();
});
