import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc, untypedFrom: vi.fn() }));
vi.mock('@/hooks/useSearchIntelligence', () => ({
  callSearchIntelligence: vi.fn(),
  createTagFromProposal: vi.fn(),
}));
import { decideOpenReview, type ReviewItem } from '../useAdminReview';
import { DECISION_TIMEOUT_MS, ReviewClosedError } from '../useReviewStatus';

const item = {
  id: 'source',
  queue_type: 'event-quality',
  meta: { review_case: { id: 'case', family: 'record', fingerprint: 'f' } },
} as unknown as ReviewItem;
const open = { open: true, changed: false, decided_by: null };
const closed = { open: false, changed: false, decided_by: 'automation' };
/** Answers per function; an array is consumed one call at a time. */
function answer(map: Record<string, unknown>) {
  rpc.mockImplementation((fn: string) => {
    const value = Array.isArray(map[fn]) ? (map[fn] as unknown[]).shift() : map[fn];
    return value instanceof Promise ? value : Promise.resolve({ data: value ?? null, error: null });
  });
}
const called = () => rpc.mock.calls.map(([fn]) => fn);

describe('saving a review that may already be decided', () => {
  beforeEach(() => void rpc.mockReset());
  afterEach(() => void vi.useRealTimers());

  it('does not save a case that was decided automatically and takes it off the list', async () => {
    answer({ get_admin_review_status: closed });
    await expect(
      decideOpenReview({ item, action: 'approve', payload: { archive_venues: ['venue'] } }),
    ).rejects.toThrow(new ReviewClosedError('automation'));
    expect(called()).toEqual(['get_admin_review_status', 'reconcile_admin_review_cases']);
    expect(rpc).toHaveBeenNthCalledWith(1, 'get_admin_review_status', {
      p_queue_type: 'event-quality',
      p_item_id: 'source',
      p_case_id: 'case',
      p_fingerprint: 'f',
    });
  });

  it('identifies a concurrent decision after a rejected write', async () => {
    answer({
      get_admin_review_status: closed,
      decide_admin_review_case: Promise.resolve({
        data: null,
        error: { code: 'PT409', message: 'This item is no longer pending. Refresh the queue.' },
      }),
    });
    await expect(decideOpenReview({ item, action: 'approve' })).rejects.toBeInstanceOf(
      ReviewClosedError,
    );
    expect(called()).toEqual([
      'decide_admin_review_case',
      'get_admin_review_status',
      'reconcile_admin_review_cases',
    ]);
  });

  it('asks for another look when the evidence changed', async () => {
    answer({ get_admin_review_status: { ...open, changed: true } });
    await expect(
      decideOpenReview({ item, action: 'approve', payload: { archive_venues: ['venue'] } }),
    ).rejects.toThrow(/changed since/);
    expect(called()).toEqual(['get_admin_review_status']);
  });

  it('saves fingerprinted records in one request', async () => {
    answer({
      get_admin_review_status: Promise.resolve({ data: null, error: { message: 'down' } }),
      decide_admin_review_case: { ok: true },
    });
    await expect(decideOpenReview({ item, action: 'approve' })).resolves.toBeUndefined();
    expect(called()).toEqual(['decide_admin_review_case']);
  });

  it('reports changed evidence after a rejected record write', async () => {
    answer({
      get_admin_review_status: { ...open, changed: true },
      decide_admin_review_case: { ok: false },
    });
    await expect(decideOpenReview({ item, action: 'approve' })).rejects.toThrow(/changed since/);
    expect(called()).toEqual(['decide_admin_review_case', 'get_admin_review_status']);
  });

  it('keeps the real error of a case that is still open', async () => {
    answer({
      get_admin_review_status: [open, open],
      decide_admin_review_case: { ok: false, error: 'Confirm the affected records' },
    });
    await expect(decideOpenReview({ item, action: 'approve' })).rejects.toThrow('Confirm the');
  });

  it('ends "Saving…" when the server never answers', async () => {
    vi.useFakeTimers();
    answer({
      get_admin_review_status: [open, open],
      decide_admin_review_case: new Promise(() => undefined),
    });
    const result = expect(decideOpenReview({ item, action: 'approve' })).rejects.toThrow(
      /did not answer/,
    );
    await vi.advanceTimersByTimeAsync(DECISION_TIMEOUT_MS + 1);
    await result;
  });
});
