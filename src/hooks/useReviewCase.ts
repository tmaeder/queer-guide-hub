import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedSupabase, untypedRpc, untypedFrom } from '@/integrations/supabase/untyped';
import type { ReviewItem } from './useAdminReview';
import { DECISION_TIMEOUT_MS, useAssertReviewOpen, withTimeout } from './useReviewStatus';

export interface ReviewCaseInfo {
  id: string;
  family: 'artwork' | 'venue' | 'city_identity' | 'business_link' | 'record';
  stage: 'ready' | 'research' | 'blocked';
  fingerprint: string;
  member_count: number;
}
export interface ReviewCaseDetails {
  id: string;
  family: ReviewCaseInfo['family'];
  fingerprint: string;
  members: Array<ReviewItem & { current_record?: Record<string, unknown> | null }>;
  item?: ReviewItem;
  candidates?: Record<string, unknown>[] | null;
  city_context?: Record<string, unknown> | null;
  business_context?: BusinessMergeEvidence | null;
  research_enabled?: boolean;
  research: {
    status: string;
    attempts: number;
    last_attempt_at: string | null;
    next_attempt_at: string | null;
    outcome: Record<string, unknown>;
  } | null;
}

interface BusinessRecordEvidence {
  id?: string;
  updated_at?: string;
  roles?: string[];
  safety_gated?: boolean | null;
  name: string;
  city?: string | null;
  country?: string | null;
  address?: string | null;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  closed?: boolean;
}

export interface BusinessMergeEvidence {
  organization: BusinessRecordEvidence;
  previous_venue: BusinessRecordEvidence | null;
  surviving_venue: BusinessRecordEvidence | null;
  surviving_organization: BusinessRecordEvidence | null;
  venue_merge_at: string | null;
  pending_fields: string[];
  field_transfer?: Record<string, unknown>;
}
export const reviewCaseInfo = (item: ReviewItem) => item.meta.review_case as ReviewCaseInfo;
export function useReviewCase(id: string | null, poll = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['review-case-details', user?.id, id],
    enabled: !!user?.id && !!id,
    queryFn: async ({ signal }): Promise<ReviewCaseDetails | null> => {
      const { data, error } = await untypedSupabase
        .rpc('get_admin_review_case_details', { p_case_id: id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as ReviewCaseDetails | null;
    },
    staleTime: 15_000,
    refetchInterval: poll ? 30_000 : false,
  });
}
export function useRetryReviewResearch() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untypedRpc('retry_admin_review_research', { p_case_id: id });
      if (error) throw new Error(error.message);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['review-case-details'] });
      void client.invalidateQueries({ queryKey: ['admin-review'] });
      void client.invalidateQueries({ queryKey: ['admin-review-summary'] });
      void client.invalidateQueries({ queryKey: ['admin-review-machine'] });
    },
  });
}

export function useCityIdentityRelated(cityId: string, counts: Record<string, unknown>) {
  return useQuery({
    queryKey: ['city-identity-related', cityId],
    enabled: !!cityId,
    queryFn: async ({ signal }) => {
      const sources = [
        { table: 'venues', fields: 'id,name,address,latitude,longitude', label: 'Venue' },
        {
          table: 'events',
          fields: 'id,title,venue_name,start_date,latitude,longitude',
          label: 'Event',
        },
        { table: 'organizations', fields: 'id,name,address', label: 'Organization' },
        { table: 'hotels', fields: 'id,name,address', label: 'Hotel' },
      ].filter((source) => Number(counts[source.table]) > 0);
      const results = await Promise.all(
        sources.map(async (source) => {
          const { data, error } = await untypedFrom(source.table)
            .select(source.fields)
            .eq('city_id', cityId)
            .limit(10)
            .abortSignal(signal);
          if (error) throw new Error(error.message);
          return ((data ?? []) as unknown as Record<string, unknown>[]).map(
            (record): Record<string, unknown> => ({
              ...record,
              kind: source.label,
            }),
          );
        }),
      );
      return results.flat();
    },
    staleTime: 30_000,
  });
}

const caseRef = (id: string, fingerprint: string) => ({
  id,
  queue_type: 'review-case',
  meta: { review_case: { id, fingerprint } },
});
const decisionRpc: typeof untypedRpc = (fn, args) =>
  withTimeout(
    untypedRpc(fn, args),
    DECISION_TIMEOUT_MS,
    'The server did not answer. Reload the case before saving again.',
  );
export interface CityIdentityDecision {
  caseId: string;
  fingerprint: string;
  updatedAt: string;
  outcome: 'correct' | 'confirm' | 'merge' | 'archive' | 'reference';
  fields?: Record<string, unknown>;
  targetId?: string;
  targetUpdatedAt?: string;
  notes?: string;
  confirm?: boolean;
}
export function useCityIdentityDecision() {
  const client = useQueryClient();
  const assertOpen = useAssertReviewOpen();
  return useMutation({
    mutationFn: async (decision: CityIdentityDecision) => {
      await assertOpen(caseRef(decision.caseId, decision.fingerprint));
      const { data, error } = await decisionRpc<{
        ok: boolean;
        closed: boolean;
        message: string;
        updated_at?: string;
      }>('admin_review_city_identity', {
        p_case_id: decision.caseId,
        p_fingerprint: decision.fingerprint,
        p_updated_at: decision.updatedAt,
        p_outcome: decision.outcome,
        p_fields: decision.fields ?? {},
        p_target_id: decision.targetId ?? null,
        p_target_updated_at: decision.targetUpdatedAt ?? null,
        p_notes: decision.notes?.trim() || null,
        p_confirm: decision.confirm ?? false,
      });
      if (error) throw new Error(error.message);
      if (!data?.ok) throw new Error(data?.message || 'Place review was not saved.');
      return data;
    },
    onSuccess: () => {
      for (const key of [
        'review-case-details',
        'admin-review',
        'admin-review-summary',
        'admin-review-machine',
        'city-identity-related',
      ])
        void client.invalidateQueries({ queryKey: [key] });
    },
  });
}

export function useBusinessIdentityDecision() {
  const client = useQueryClient();
  const assertOpen = useAssertReviewOpen();
  return useMutation({
    mutationFn: async (decision: {
      caseId: string;
      fingerprint: string;
      updatedAt: string;
      targetId: string | null;
      targetUpdatedAt: string | null;
      outcome: 'merge' | 'separate' | 'link_venue' | 'independent';
      sourceUrl: string;
      notes: string;
      confirm: boolean;
    }) => {
      await assertOpen(caseRef(decision.caseId, decision.fingerprint));
      const { data, error } = await decisionRpc<{ ok: boolean; message: string }>(
        'admin_review_business_identity',
        {
          p_case_id: decision.caseId,
          p_fingerprint: decision.fingerprint,
          p_updated_at: decision.updatedAt,
          p_target_id: decision.targetId,
          p_target_updated_at: decision.targetUpdatedAt,
          p_outcome: decision.outcome,
          p_source_url: decision.sourceUrl,
          p_notes: decision.notes.trim() || null,
          p_confirm: decision.confirm,
        },
      );
      if (error) throw new Error(error.message);
      if (!data?.ok) throw new Error(data?.message || 'Business review was not saved.');
      return data;
    },
    onSuccess: () => {
      for (const key of [
        'review-case-details',
        'admin-review',
        'admin-review-summary',
        'admin-review-machine',
      ])
        void client.invalidateQueries({ queryKey: [key] });
    },
  });
}
