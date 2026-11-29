import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import type { DiagramRights } from '@/lib/knowledge/diagramRights';

/** Approval and rights remain private under the existing editorial-event RLS. */
export function useKnowledgeDiagramApproval(batchId: string) {
  return useQuery({
    queryKey: ['knowledge-editorial', 'diagram-approval', batchId],
    enabled: Boolean(batchId),
    queryFn: async () => {
      const result = await untypedFrom('knowledge_editorial_events')
        .select('detail')
        .eq('batch_id', batchId)
        .eq('action', 'approve_diagrams')
        .order('created_at', { ascending: false })
        .limit(1);
      if (result.error) throw new Error(result.error.message);
      const detail = result.data?.[0]?.detail as unknown as
        { approved_manifest?: { diagrams?: DiagramRights[] } } | undefined;
      const diagrams = detail?.approved_manifest?.diagrams;
      return Array.isArray(diagrams) ? diagrams : [];
    },
    staleTime: 30_000,
  });
}
