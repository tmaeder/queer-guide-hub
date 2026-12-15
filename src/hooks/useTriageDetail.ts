import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';
import { reviewEntityTable } from '@/components/admin/review-workspace/reviewEvidence';

export function useEntityData(item: TriageItem) {
  const entityId = item.entity_id;
  const entityTable = reviewEntityTable(item.entity_table);
  const validTables = [
    'venues',
    'events',
    'news_articles',
    'personalities',
    'cities',
    'countries',
    'marketplace_listings',
    'marketplace_brands',
    'queer_villages',
    'organizations',
    'hotels',
    'cms_content',
    'cms_pages',
    'guides',
    'unified_tags',
    'milestones',
    'community_groups',
  ];
  const expectedRecord = Boolean(entityId && entityTable && validTables.includes(entityTable));

  const query = useQuery({
    queryKey: ['entity-preview', entityTable, entityId],
    queryFn: async ({ signal }) => {
      if (!entityId || !entityTable) return null;
      if (!validTables.includes(entityTable)) return null;
      const { data, error } = await untypedFrom(entityTable)
        .select('*')
        .eq('id', entityId)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown> | null;
    },
    enabled: expectedRecord && item.queue_type !== 'dedup-review',
    staleTime: 60_000,
  });
  return { ...query, expectedRecord };
}

export function useStagingData(item: TriageItem) {
  return useQuery({
    queryKey: ['staging-detail', item.id],
    queryFn: async ({ signal }) => {
      if (item.queue_type !== 'staging') return null;
      // `ai_validation_result` / `ai_validation_status` added 2026-10-04. The
      // panel could not say WHY a row was queued: the validator's warning codes
      // are the only record of that, `triage_src_staging` does not project them
      // and `get_unified_triage_queue`'s fixed 15-key projection has no slot for
      // them, so this select was the only place they could come from. A grep for
      // `ai_validation_result` across src/ previously matched zero triage
      // components.
      const { data, error } = await untypedFrom('ingestion_staging')
        .select(
          'raw_data, normalized_data, enriched_data, dedup_match_id, dedup_match_table, dedup_match_score, ai_confidence_score, source_type, target_table, ai_validation_result, ai_validation_status',
        )
        .eq('id', item.id)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown> | null;
    },
    enabled: item.queue_type === 'staging',
    staleTime: 60_000,
  });
}

export function useUpdateStagingReviewFields(item: TriageItem) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: Record<string, unknown>) => {
      if (item.queue_type !== 'staging')
        throw new Error('Only staging items can be corrected here.');
      const { data, error } = await untypedRpc<Record<string, unknown>>(
        'update_staging_review_fields',
        { p_item_id: item.id, p_changes: changes },
      );
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staging-detail', item.id] });
      queryClient.invalidateQueries({ queryKey: ['triage-queue'] });
    },
  });
}

const DEDUP_MATCH_TABLES = [
  'venues',
  'events',
  'news_articles',
  'personalities',
  'cities',
  'countries',
  'marketplace_listings',
  'organizations',
  'hotels',
];

/** Fetches the live entity a staging row's dedup pass matched against, so the
 * admin can compare incoming data with what's already published. */
export function useDedupMatchData(stagingData: Record<string, unknown> | null | undefined) {
  const matchId = stagingData?.dedup_match_id as string | null | undefined;
  const matchTable = stagingData?.dedup_match_table as string | null | undefined;
  const enabled = !!matchId && !!matchTable && DEDUP_MATCH_TABLES.includes(matchTable);

  return useQuery({
    queryKey: ['dedup-match', matchTable, matchId],
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedFrom(matchTable as string)
        .select('*')
        .eq('id', matchId as string)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown> | null;
    },
    enabled,
    staleTime: 60_000,
  });
}
