import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { VenueLocationOnlyReview } from '../VenueLocationOnlyReview';
import { isCabaRegionReview } from '../venueLocationOnly';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: { rpc } }));
const item = {
  id: 'f4c27d17-5b35-4bc3-88a2-24ce9e9bef29',
  queue_type: 'general-review',
  content_type: 'venue',
  entity_table: 'venues',
  meta: {
    review_type: 'city_link_conflict',
    details: {
      reason: 'region conflict',
      expected_region: 'AR-B',
      restricted: false,
      hard_blocker: true,
    },
  },
} as unknown as ReviewItem;
const context = {
  venue_id: 'venue',
  name: 'Public venue',
  city: 'Buenos Aires',
  state: 'Buenos Aires',
  next_state: 'Autonomous City of Buenos Aires',
  address: 'Exact street',
  postal_code: '1089',
  official_url: 'https://operator.example.test/contact',
  fingerprint: 'opaque',
};
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function renderCase(editing = vi.fn()) {
  return render(
    <QueryClientProvider client={client()}>
      <VenueLocationOnlyReview item={item} onEditingChange={editing} />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  rpc.mockReset();
});
describe('CABA state-only protected review', () => {
  it('routes only the three IDs through the existing action and preserves other cases', () => {
    expect(isCabaRegionReview(item)).toBe(true);
    expect(isCabaRegionReview({ ...item, id: 'other' })).toBe(false);
    expect(
      isCabaRegionReview({
        ...item,
        meta: { ...item.meta, details: { ...(item.meta.details as object), restricted: true } },
      }),
    ).toBe(false);
    expect(
      isCabaRegionReview({
        ...item,
        meta: { ...item.meta, details: { ...(item.meta.details as object), member_count: 2 } },
      }),
    ).toBe(false);
  });
  it('loads only after click, requires exact evidence and confirmation, posts only state correction context', async () => {
    rpc.mockImplementation((name: string) =>
      name === 'get_caba_region_review_context'
        ? { abortSignal: () => Promise.resolve({ data: context, error: null }) }
        : Promise.resolve({ data: { venue_id: 'venue', state: context.next_state }, error: null }),
    );
    const editing = vi.fn();
    renderCase(editing);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Correct CABA state only' }));
    await screen.findByText('Postal code 1089 stays unchanged and has not been verified here.');
    expect(rpc).toHaveBeenCalledWith('get_caba_region_review_context', { p_review_id: item.id });
    expect(screen.queryByRole('textbox', { name: 'Verified postal code' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Street address' })).toBeNull();
    const submit = screen.getByRole('button', { name: 'Save state only' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const note = screen.getByRole('textbox', { name: 'What the official source verifies' });
    fireEvent.change(note, {
      target: { value: 'Official public operator confirms exact street in CABA.' },
    });
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(submit.disabled).toBe(false);
    fireEvent.change(note, {
      target: { value: 'Official operator confirms exact business and street in CABA.' },
    });
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(submit);
    await screen.findByText(/State saved. Normal review/);
    expect(rpc).toHaveBeenCalledWith('save_caba_region_review', {
      p_review_id: item.id,
      p_expected_fingerprint: 'opaque',
      p_source_url: context.official_url,
      p_source_note: 'Official operator confirms exact business and street in CABA.',
      p_confirmed: true,
    });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(editing).toHaveBeenCalledWith(true);
  });
  it('unavailable context provides no save and no fallback', async () => {
    rpc.mockImplementation(() => ({
      abortSignal: () => Promise.resolve({ data: null, error: null }),
    }));
    renderCase();
    fireEvent.click(screen.getByRole('button', { name: 'Correct CABA state only' }));
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Save state only' })).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('server conflict does not claim success or resolve review', async () => {
    rpc.mockImplementation((name: string) =>
      name === 'get_caba_region_review_context'
        ? { abortSignal: () => Promise.resolve({ data: context, error: null }) }
        : Promise.resolve({ data: null, error: { message: 'Review evidence changed' } }),
    );
    renderCase();
    fireEvent.click(screen.getByRole('button', { name: 'Correct CABA state only' }));
    const note = await screen.findByRole('textbox', { name: 'What the official source verifies' });
    fireEvent.change(note, {
      target: { value: 'Verified exact public venue locality from operator source.' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Save state only' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Review evidence changed'),
    );
    expect(screen.queryByText(/State saved/)).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
