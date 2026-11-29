import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import type { KnowledgeBatch } from '@/lib/knowledge/editorial';
import type {
  KnowledgeReviewEntry,
  KnowledgeReviewItem,
  KnowledgeReviewProposal,
} from '@/lib/knowledge/reviewIntegration';

/** Private, lightweight summaries. Never load article bodies or source excerpts into lists. */
export function useKnowledgeReviewIndex(enabled = true) {
  return useQuery({
    queryKey: ['knowledge-editorial', 'index'],
    enabled,
    queryFn: async () => {
      const [entries, proposals, batches, errors] = await Promise.all([
        untypedFrom('knowledge_editorial_entries')
          .select('id,batch_id,entity_type,entity_id,name,pilot_group')
          .order('name'),
        untypedFrom('knowledge_editorial_proposals')
          .select('id,entry_id,status,checks,rubric,checked_at,published_at,updated_at')
          .order('created_at', { ascending: false }),
        untypedFrom('knowledge_editorial_batches')
          .select('*')
          .order('created_at', { ascending: false }),
        untypedFrom('knowledge_editorial_events')
          .select('proposal_id,detail,created_at')
          .eq('action', 'worker_error')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);
      for (const result of [entries, proposals, batches, errors])
        if (result.error) throw new Error(result.error.message);
      const latest = new Map<string, KnowledgeReviewProposal>();
      for (const proposal of (proposals.data ?? []) as unknown as KnowledgeReviewProposal[]) {
        if (!latest.has(proposal.entry_id)) latest.set(proposal.entry_id, proposal);
      }
      const failures = (errors.data ?? []) as unknown as {
        proposal_id: string;
        detail: { reason?: string };
        created_at: string;
      }[];
      const items: KnowledgeReviewItem[] = (
        (entries.data ?? []) as unknown as KnowledgeReviewEntry[]
      ).map((entry) => {
        const proposal = latest.get(entry.id);
        const error = failures.find((event) => event.proposal_id === proposal?.id);
        const workerError =
          error &&
          (!proposal?.checked_at || Date.parse(error.created_at) > Date.parse(proposal.checked_at))
            ? error.detail?.reason
            : undefined;
        return { entry, proposal, workerError };
      });
      return { items, batches: (batches.data ?? []) as unknown as KnowledgeBatch[] };
    },
    staleTime: 30_000,
  });
}
