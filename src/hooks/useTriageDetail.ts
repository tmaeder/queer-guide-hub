import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DECISION_TIMEOUT_MS, useAssertReviewOpen, withTimeout } from '@/hooks/useReviewStatus';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';
import { reviewEntityTable } from '@/components/admin/review-workspace/reviewEvidence';
import { fetchPickEntities, type GuideEntityType } from '@/lib/guidePickAdapters';

export async function hydrateReviewGuides(
  guides: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  const picksFor = (guide: Record<string, unknown>) =>
    (Array.isArray(guide.guide_picks)
      ? (guide.guide_picks as Record<string, unknown>[])
      : []
    ).filter((pick) => !pick.is_orphaned);
  const picks = guides.flatMap(picksFor);
  const entities = await fetchPickEntities(
    picks
      .filter((pick) => typeof pick.entity_id === 'string' && typeof pick.entity_type === 'string')
      .map((pick) => ({
        entity_id: pick.entity_id as string,
        entity_type: pick.entity_type as GuideEntityType,
      })),
  );
  return guides.map((guide) => ({
    ...guide,
    review_sections: (Array.isArray(guide.guide_sections)
      ? (guide.guide_sections as Record<string, unknown>[])
      : []
    )
      .slice()
      .sort((a, b) => Number(a.position) - Number(b.position))
      .map((section) => section.body_md)
      .filter(Boolean),
    review_picks: picksFor(guide)
      .slice()
      .sort((a, b) => Number(a.position) - Number(b.position))
      .map((pick) => ({
        name: entities.get(`${pick.entity_type}:${pick.entity_id}`)?.name ?? 'Target unavailable',
        rationale: pick.rationale_md,
        pros: pick.pros,
        cons: pick.cons,
        access_note: pick.access_note,
        safety_note: pick.safety_note,
        sources: pick.source_urls,
        verified_at: pick.verified_at,
      })),
  }));
}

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
        .select(entityTable === 'guides' ? '*,guide_picks(*),guide_sections(*)' : '*')
        .eq('id', entityId)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (data && entityTable === 'guides')
        return (await hydrateReviewGuides([data as unknown as Record<string, unknown>]))[0];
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
  const assertOpen = useAssertReviewOpen();
  return useMutation({
    mutationFn: async (changes: Record<string, unknown>) => {
      if (item.queue_type !== 'staging')
        throw new Error('Only staging items can be corrected here.');
      await assertOpen(item);
      const { data, error } = await withTimeout(
        untypedRpc<Record<string, unknown>>('update_staging_review_fields', {
          p_item_id: item.id,
          p_changes: changes,
        }),
        DECISION_TIMEOUT_MS,
        'The server did not answer. Reload the case before saving again.',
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
