import {
  DECISION_TIMEOUT_MS,
  useAssertReviewOpen,
  withTimeout,
  type ReviewRef,
} from '@/hooks/useReviewStatus';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import {
  publicEventMappingDetails,
  type CityMappingScope,
} from '@/components/admin/review-workspace/cityMappingScope';
import type { ReviewItem } from './useAdminReview';
import { reviewEntityTable } from '@/components/admin/review-workspace/reviewEvidence';

const TABLES = new Set([
  'venues',
  'events',
  'news_articles',
  'personalities',
  'cities',
  'countries',
  'queer_villages',
  'marketplace_listings',
  'marketplace_brands',
  'organizations',
  'unified_tags',
  'milestones',
  'hotels',
  'community_groups',
]);
export interface ReviewContext {
  record: Record<string, unknown> | null;
  location: string | null;
  signals: Record<string, unknown>[];
  candidate?: Record<string, unknown> | null;
  /** personality_claim_sources rows, for person publication only. */
  claims?: Record<string, unknown>[];
  related?: { label: string; record: Record<string, unknown> | null };
  cityMappingScope?: CityMappingScope | null;
}
export function useReviewContext(
  item: ReviewItem,
  candidateOrganizationId?: string | null,
  enabled = true,
) {
  const { user } = useAuth();
  const table = reviewEntityTable(item.entity_table);
  const mapping = publicEventMappingDetails(item);
  const proposed = item.meta?.org as { id?: string } | undefined;
  const relatedTable =
    item.queue_type === 'group-requests'
      ? 'profiles'
      : item.queue_type === 'tag-merges'
        ? 'unified_tags'
        : item.queue_type === 'milestone-duplicates'
          ? 'milestones'
          : null;
  const relatedId =
    item.meta?.[
      item.queue_type === 'group-requests'
        ? 'applicant_id'
        : item.queue_type === 'tag-merges'
          ? 'duplicate_id'
          : 'milestone_id_2'
    ];
  const candidateId =
    item.queue_type === 'org-link-review'
      ? candidateOrganizationId === undefined
        ? proposed?.id
        : candidateOrganizationId
      : null;
  return useQuery({
    queryKey: [
      'review-context',
      user?.id,
      item.queue_type,
      table,
      item.entity_id,
      ...(mapping ? [item.id, mapping.evidence] : []),
      ...(relatedTable ? [relatedTable, relatedId] : []),
      ...(candidateId ? [candidateId] : []),
    ],
    enabled: enabled && !!user?.id && !!item.entity_id && !!table && TABLES.has(table),
    queryFn: async ({ signal }): Promise<ReviewContext> => {
      const [{ data, error }, relatedResult] = await Promise.all([
        untypedFrom(table!).select('*').eq('id', item.entity_id!).abortSignal(signal).maybeSingle(),
        relatedTable && typeof relatedId === 'string'
          ? untypedFrom(relatedTable)
              .select(relatedTable === 'profiles' ? 'display_name,avatar_url' : '*')
              .eq(relatedTable === 'profiles' ? 'user_id' : 'id', relatedId)
              .abortSignal(signal)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (error) throw new Error(error.message);
      if (relatedResult.error) throw new Error(relatedResult.error.message);
      const record = data as Record<string, unknown> | null;
      const names = await Promise.all(
        (['cities', 'countries'] as const).map(async (lookup) => {
          const id = record?.[lookup === 'cities' ? 'city_id' : 'country_id'];
          if (typeof id !== 'string') return null;
          const result = await untypedFrom(lookup)
            .select('name')
            .eq('id', id)
            .abortSignal(signal)
            .maybeSingle();
          if (result.error) throw new Error(result.error.message);
          return (result.data as { name?: string } | null)?.name ?? null;
        }),
      );
      let signals: Record<string, unknown>[] = [];
      if (item.queue_type === 'liveness') {
        const result = await untypedFrom('entity_existence_signals')
          .select('signal_kind,verdict,source,details,observed_at')
          .eq('entity_type', item.content_type)
          .eq('entity_id', item.entity_id!)
          .order('observed_at', { ascending: false })
          .limit(12)
          .abortSignal(signal);
        if (result.error) throw new Error(result.error.message);
        signals = (result.data ?? []) as Record<string, unknown>[];
      }
      let candidate: Record<string, unknown> | null = null;
      if (candidateId) {
        const result = await untypedFrom('organizations')
          .select('name,address,website,phone,description,status')
          .eq('id', candidateId)
          .abortSignal(signal)
          .maybeSingle();
        if (result.error) throw new Error(result.error.message);
        candidate = result.data as Record<string, unknown> | null;
        // Emails are not readable through the table; staff read them through this RPC.
        if (candidate) {
          const email = await untypedRpc<string>('admin_entity_email', {
            p_table: 'organizations',
            p_id: candidateId,
          });
          if (email.error) throw new Error(email.error.message);
          candidate = { ...candidate, email: email.data ?? null };
        }
      }
      let claims: Record<string, unknown>[] | undefined;
      let related: ReviewContext['related'];
      if (relatedTable) {
        related = {
          label:
            relatedTable === 'profiles'
              ? 'Applicant'
              : relatedTable === 'unified_tags'
                ? 'Tag to merge'
                : 'Other milestone',
          record: relatedResult.data as Record<string, unknown> | null,
        };
      }
      if (item.queue_type === 'personality-publication') {
        const result = await untypedFrom('personality_claim_sources')
          .select(
            'field_name,verification_status,verified_value,verified_source_url,verified_language,reviewed_by',
          )
          .eq('personality_id', item.entity_id!)
          .abortSignal(signal);
        if (result.error) throw new Error(result.error.message);
        claims = (result.data ?? []) as Record<string, unknown>[];
      }
      let cityMappingScope: CityMappingScope | null | undefined;
      if (mapping) {
        const result = await untypedRpc<CityMappingScope | null>(
          'get_public_event_mapping_group_scope',
          {
            p_review_id: item.id,
            p_expected_evidence: typeof mapping.evidence === 'string' ? mapping.evidence : null,
          },
        );
        if (result.error) throw new Error(result.error.message);
        cityMappingScope = result.data;
      }
      return {
        record,
        location: names.filter(Boolean).join(', ') || null,
        signals,
        candidate,
        claims,
        related,
        cityMappingScope,
      };
    },
    staleTime: mapping ? 0 : 30_000,
  });
}

/** Fields a reviewer may fill in inline, per table. Anything else goes through the editor. */
const INLINE_FIELDS: Record<string, readonly string[]> = {
  personalities: ['description', 'lgbti_details', 'lgbti_connection'],
  events: [
    'start_date',
    'end_date',
    'description',
    'website',
    'ticket_url',
    'event_type',
    'tags',
    'address',
    'city',
    'country',
    'postal_code',
    'timezone',
    'latitude',
    'longitude',
    'city_id',
    'country_id',
  ],
};

export function reviewInlineFields(table: string | null | undefined) {
  return INLINE_FIELDS[table ?? ''] ?? [];
}

/** Save a few fields of the record under review, then reload its review context. */
export function useSaveReviewFields(
  table: string | null | undefined,
  id: string | null | undefined,
  expectedUpdatedAt?: string,
  expectedValues?: Record<string, unknown>,
  /** The case this edit belongs to; it must still be open. */
  review?: ReviewRef,
) {
  const queryClient = useQueryClient();
  const assertOpen = useAssertReviewOpen();
  return useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const allowed = reviewInlineFields(table);
      const patch = Object.fromEntries(
        Object.entries(values).filter(([key]) => allowed.includes(key)),
      );
      if (!table || !id || !Object.keys(patch).length) throw new Error('Nothing to save.');
      for (const field of ['start_date', 'end_date']) {
        if (field in patch && patch[field] && !Number.isFinite(Date.parse(String(patch[field]))))
          throw new Error('Enter a valid event date and time.');
      }
      if (review) await assertOpen(review);
      const changedFields = Object.keys(patch);
      if (table === 'events') patch.updated_at = new Date().toISOString();
      let update = untypedFrom(table)
        .update(patch as Record<string, never>)
        .eq('id', id);
      if (expectedUpdatedAt) update = update.eq('updated_at', expectedUpdatedAt);
      if (expectedValues) {
        for (const field of changedFields) {
          const previous = expectedValues[field];
          update =
            previous == null
              ? update.is(field, null)
              : update.eq(
                  field,
                  Array.isArray(previous)
                    ? `{${previous.map((value) => JSON.stringify(value)).join(',')}}`
                    : previous,
                );
        }
      }
      const { data, error } = await withTimeout(
        update.select('id'),
        DECISION_TIMEOUT_MS,
        'The server did not answer. Reload the case before saving again.',
      );
      if (error) throw new Error(error.message);
      // RLS filters an UPDATE silently: a role without write access matches 0 rows and gets no
      // error, which would read as saved while the record is unchanged.
      if (!data?.length)
        throw new Error(
          expectedUpdatedAt
            ? 'Record changed or editing is unavailable. Keep your draft, then reload before saving.'
            : "You can't edit this record.",
        );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['review-context'] }),
  });
}
