import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { CityLinkReceiptRetry } from '../CityLinkReceiptRetry';
import { isPublicCityLinkRetry } from '../cityLinkReceiptRetryEligibility';
const rpc = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedSupabase: { rpc },
  untypedRpc: mutate,
}));
const evidence = 'a'.repeat(32);
const item = {
  id: 'native',
  queue_type: 'general-review',
  content_type: 'venue',
  entity_table: 'venues',
  meta: {
    review_type: 'city_link_conflict',
    details: { reason: 'region conflict', hard_blocker: true, restricted: false, evidence },
  },
} as unknown as ReviewItem;
const context = {
  review_id: 'native',
  native_evidence: evidence,
  case_id: 'native-independent-case',
  case_fingerprint: 'case-fp',
  proof: 'current-proof',
  source_url: 'https://spartacus.gayguide.travel/goingout/de/city/123_Cinema',
};
const renderItem = (value: ReviewItem) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CityLinkReceiptRetry item={value} />
    </QueryClientProvider>,
  );
describe('exact public city link retry', () => {
  it('resolves native ID to current exact case proof, and only queues on explicit button click', async () => {
    rpc.mockReset().mockImplementation(() => ({
      abortSignal: () => Promise.resolve({ data: context, error: null }),
    }));
    mutate
      .mockReset()
      .mockResolvedValue({ data: { queued: true, case_id: context.case_id }, error: null });
    renderItem(item);
    const button = await screen.findByRole('button', { name: 'Queue exact source recheck' });
    expect(rpc).toHaveBeenCalledWith('get_jev_public_city_link_retry_context', {
      p_review_id: 'native',
      p_native_evidence: evidence,
    });
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText(/review remains open; no record or decision was changed/);
    expect(mutate).toHaveBeenCalledExactlyOnceWith('queue_jev_public_city_link_retry', {
      p_review_id: 'native',
      p_native_evidence: evidence,
      p_case_id: context.case_id,
      p_case_fingerprint: context.case_fingerprint,
      p_proof: context.proof,
    });
  });
  it('does not expose retry for protected/grouped/other findings', () => {
    rpc.mockReset();
    mutate.mockReset();
    const change = (details: object) => ({
      ...item,
      meta: {
        ...item.meta,
        details: { ...(item.meta.details as Record<string, unknown>), ...details },
      },
    });
    for (const value of [
      change({ restricted: true }),
      change({ member_count: 2 }),
      change({ member_ids: ['hidden'] }),
      change({ mapping_source: 'source' }),
      change({ reason: 'city region boundary' }),
      change({ evidence: 'wrong' }),
      { ...item, queue_type: 'staging' },
    ]) {
      expect(isPublicCityLinkRetry(value as ReviewItem)).toBe(false);
      const view = renderItem(value as ReviewItem);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      view.unmount();
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });
  it('fails closed on unavailable, mismatched native context or stale mutation', async () => {
    rpc.mockReset().mockImplementation(() => ({
      abortSignal: () => Promise.resolve({ data: { ...context, review_id: 'other' }, error: null }),
    }));
    mutate.mockReset();
    const view = renderItem(item);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
    view.unmount();
    rpc.mockReset().mockImplementation(() => ({
      abortSignal: () => Promise.resolve({ data: context, error: null }),
    }));
    mutate.mockResolvedValue({
      data: null,
      error: { message: 'Review or source evidence changed; reload before retrying.' },
    });
    renderItem(item);
    fireEvent.click(await screen.findByRole('button', { name: 'Queue exact source recheck' }));
    await screen.findByRole('alert');
    expect(screen.queryByText(/review remains open/)).not.toBeInTheDocument();
  });
});
