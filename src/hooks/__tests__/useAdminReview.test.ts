import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), search: vi.fn(), createTag: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: mocks.rpc, untypedFrom: vi.fn() }));
vi.mock('@/hooks/useSearchIntelligence', () => ({
  callSearchIntelligence: mocks.search,
  createTagFromProposal: mocks.createTag,
}));
import { decideReview, type ReviewItem } from '../useAdminReview';
const item = (queue_type: string, meta: Record<string, unknown> = {}) =>
  ({ id: 'source-id', queue_type, entity_id: 'entity-id', meta }) as ReviewItem;
describe('review decision adapters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('saves a grouped selection with its source-qualified keys and current fingerprint', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await decideReview({
      item: item('review-group'),
      action: 'approve',
      payload: {
        proposal_group: { fingerprint: 'fresh', selected: ['tags:a'], reviewed_values: {} },
      },
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('decide_admin_review_group', {
      p_group_id: 'source-id',
      p_fingerprint: 'fresh',
      p_selected: ['tags:a'],
      p_action: 'approve',
      p_payload: {},
      p_reviewed_values: {},
    });
  });
  it('never falls back to individual approval when grouped decision fails', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Suggestions changed' } });
    await expect(
      decideReview({
        item: item('review-group'),
        action: 'approve',
        payload: {
          proposal_group: { fingerprint: 'old', selected: ['tags:a'] },
        },
      }),
    ).rejects.toThrow('Suggestions changed');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it.each(['venue', 'landmark', 'outdoor'])(
    'matches %s locations through the transactional location adapter',
    async (kind) => {
      mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
      const location = {
        kind,
        location_id: kind === 'outdoor' ? undefined : 'place',
        fields: { latitude: 47.37, longitude: 8.54 },
      };
      await decideReview({
        item: {
          ...item('event-quality', { issue_code: 'NAMED_VENUE_UNLINKED' }),
          entity_table: 'events',
        },
        action: 'approve',
        payload: { expected_updated_at: 'stamp', event_location: location },
      });
      expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'admin_review_match_event_location', {
        p_queue_type: 'event-quality',
        p_item_id: 'source-id',
        p_expected_updated_at: 'stamp',
        p_kind: kind,
        p_location_id: location.location_id ?? null,
        p_fields: location.fields,
        p_new_location: null,
        p_case_id: null,
        p_fingerprint: null,
        p_member_ids: null,
      });
    },
  );
  it('creates and matches a missing landmark with current grouped case evidence', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const location = {
      kind: 'landmark',
      fields: { address: 'Park entrance' },
      new_location: { name: 'New Park', landmark_kind: 'park' },
    };
    await decideReview({
      item: item('review-case', {
        review_case: { id: 'case', family: 'venue', fingerprint: 'current' },
      }),
      action: 'approve',
      payload: {
        expected_updated_at: 'stamp',
        member_ids: ['one', 'two'],
        event_location: location,
      },
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      'admin_review_match_event_location',
      expect.objectContaining({
        p_item_id: 'case',
        p_case_id: 'case',
        p_fingerprint: 'current',
        p_member_ids: ['one', 'two'],
        p_kind: 'landmark',
        p_new_location: location.new_location,
        p_fields: location.fields,
      }),
    );
  });
  it('propagates location approval failure without falling back to generic approval', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, error: 'Event changed' }, error: null });
    await expect(
      decideReview({
        item: {
          ...item('event-quality', { issue_code: 'NAMED_VENUE_UNLINKED' }),
          entity_table: 'events',
        },
        action: 'approve',
        payload: { event_location: { kind: 'outdoor' }, expected_updated_at: 'old' },
      }),
    ).rejects.toThrow('Event changed');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it('refuses location payloads on unrelated reviews', async () => {
    await expect(
      decideReview({
        item: item('brand-ownership'),
        action: 'approve',
        payload: { event_location: { kind: 'outdoor' } },
      }),
    ).rejects.toThrow('cannot match an event location');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('uses only the exact boundary recheck and matching source reconciliation', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const reviewed = {
      ...item('general-review', {
        review_type: 'city_link_conflict',
        details: { reason: 'city region boundary', restricted: false, evidence: 'a'.repeat(32) },
      }),
      content_type: 'city',
      entity_table: 'cities',
    } as ReviewItem;
    await decideReview({
      item: reviewed,
      action: 'approve',
      payload: { city_boundary_recheck: 'b'.repeat(32) },
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'recheck_corrected_city_boundary', {
      p_review_id: 'source-id',
      p_expected_evidence: 'a'.repeat(32),
      p_token: 'b'.repeat(32),
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'reconcile_admin_review_cases', {
      p_queue_type: 'general-review',
      p_item_ids: ['source-id'],
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
  it('keeps stale or protected boundary rechecks from falling back to approval', async () => {
    const makeItem = (restricted: boolean) =>
      ({
        ...item('general-review', {
          review_type: 'city_link_conflict',
          details: { reason: 'city region boundary', restricted, evidence: 'a'.repeat(32) },
        }),
        content_type: 'city',
        entity_table: 'cities',
      }) as ReviewItem;
    await expect(
      decideReview({
        item: makeItem(true),
        action: 'approve',
        payload: { city_boundary_recheck: 'b'.repeat(32) },
      }),
    ).rejects.toThrow('Refresh the exact city boundary finding');
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: { ok: false, error: 'Source changed' }, error: null });
    await expect(
      decideReview({
        item: makeItem(false),
        action: 'approve',
        payload: { city_boundary_recheck: 'b'.repeat(32) },
      }),
    ).rejects.toThrow('Source changed');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it('uses the authenticated server dispatcher with the original source ID, not a UI selection key', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await decideReview({
      item: item('brand-ownership'),
      action: 'approve',
      confirm: true,
      notes: 'Public source',
      payload: { tags: ['queer_owned'] },
    });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'admin_review_action',
      expect.objectContaining({
        p_item_id: 'source-id',
        p_confirm: true,
        p_notes: 'Public source',
        p_payload: { tags: ['queer_owned'] },
      }),
    );
  });
  it('takes a cruise submission over through accept_cruise_submission, even inside a review case', async () => {
    mocks.rpc.mockResolvedValue({ data: { event_id: 'ev' }, error: null });
    const data = { title: 'Atlantis', cruise: { ports: [] } };
    await decideReview({
      item: {
        ...item('submissions', {
          review_case: { id: 'case-1', fingerprint: 'f' },
          original_queue_type: 'submissions',
          original_item_id: 'sub-1',
        }),
        content_type: 'cruise',
      },
      action: 'approve',
      payload: { cruise_event_id: null, cruise_data: data },
    });
    expect(mocks.rpc).toHaveBeenCalledWith('accept_cruise_submission', {
      p_submission_id: 'sub-1',
      p_event_id: null,
      p_data: data,
    });
    expect(mocks.rpc).not.toHaveBeenCalledWith('decide_admin_review_case', expect.anything());
  });
  it('refuses to take a cruise over without the reviewed payload', async () => {
    await expect(
      decideReview({
        item: { ...item('submissions'), content_type: 'cruise' },
        action: 'approve',
        payload: {},
      }),
    ).rejects.toThrow(/resolve every port/);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('routes selected venue matches to the transactional link applier', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await decideReview({
      item: {
        ...item('general-review', { review_type: 'venue_link_candidate' }),
        entity_table: 'events',
      },
      action: 'approve',
      payload: { venue_id: 'venue', expected_updated_at: 'timestamp' },
    });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'admin_review_link_event_venue',
      expect.objectContaining({
        p_venue_id: 'venue',
        p_expected_updated_at: 'timestamp',
        p_item_id: 'source-id',
      }),
    );
  });
  it('refuses a generic approval for venue matching without live comparison', async () => {
    await expect(
      decideReview({
        item: {
          ...item('event-quality', { issue_code: 'NAMED_VENUE_UNLINKED' }),
          entity_table: 'events',
        },
        action: 'approve',
      }),
    ).rejects.toThrow('Compare and select');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('does not treat an unsuccessful source response as approval', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, error: 'Source refused' }, error: null });
    await expect(decideReview({ item: item('venue-category'), action: 'approve' })).rejects.toThrow(
      'Source refused',
    );
  });
  it('leaves enrichment application failures visible and retryable', async () => {
    mocks.search.mockResolvedValue({
      success: true,
      data: { status: 'approved', review_notes: 'auto-apply failed: source unavailable' },
    });
    await expect(decideReview({ item: item('tag-enrichment'), action: 'approve' })).rejects.toThrow(
      'source unavailable',
    );
  });
  it('routes a successful tag enrichment through its existing applier', async () => {
    mocks.search.mockResolvedValue({ success: true, data: { status: 'applied' } });
    await decideReview({ item: item('tag-enrichment'), action: 'approve' });
    expect(mocks.search).toHaveBeenCalledWith(
      'suggestions/source-id',
      expect.objectContaining({
        method: 'PATCH',
        body: expect.objectContaining({ status: 'approved' }),
      }),
    );
  });
  it('preserves the separate mint-and-mark-applied path for new tag proposals', async () => {
    mocks.createTag.mockResolvedValue({ success: true, data: { id: 'new-tag' } });
    mocks.search.mockResolvedValue({ success: true, data: { status: 'applied' } });
    await decideReview({
      item: {
        ...item('tag-enrichment', {
          suggestion_type: 'tag',
          proposed_value: { name: 'New concept' },
        }),
        entity_id: null,
      },
      action: 'approve',
    });
    expect(mocks.createTag).toHaveBeenCalledWith('New concept');
    expect(mocks.search).toHaveBeenCalledWith(
      'suggestions/source-id',
      expect.objectContaining({ body: expect.objectContaining({ status: 'applied' }) }),
    );
  });
  it('saves glossary descriptions through authenticated atomic RPC with exact preview values', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, status: 'applied' }, error: null });
    const proposed = { field: 'description', value: 'Reviewed description' };
    const current = { value: 'Original description' };
    await decideReview({
      item: {
        ...item('tag-enrichment', {
          suggestion_type: 'description',
          proposed_value: proposed,
          current_value: current,
          review_notes: 'Previous review',
          review_case: { id: 'case', fingerprint: 'fingerprint' },
        }),
        entity_table: 'unified_tags',
      },
      action: 'approve',
      notes: 'Checked source',
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('admin_review_apply_tag_description', {
      p_id: 'source-id',
      p_expected_entity_id: 'entity-id',
      p_expected_proposal: proposed,
      p_expected_current: current,
      p_expected_notes: 'Previous review',
      p_notes: 'Checked source',
    });
    expect(mocks.search).not.toHaveBeenCalled();
  });
  it('surfaces stale glossary approval without falling back to nontransactional writes', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Description changed; refresh' } });
    await expect(
      decideReview({
        item: {
          ...item('tag-enrichment', { suggestion_type: 'description' }),
          entity_table: 'unified_tags',
        },
        action: 'approve',
      }),
    ).rejects.toThrow('Description changed; refresh');
    expect(mocks.search).not.toHaveBeenCalled();
  });
});
