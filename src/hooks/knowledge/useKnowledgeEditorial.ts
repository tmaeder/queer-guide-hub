import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type {
  KnowledgeEntry,
  KnowledgeProposal,
  KnowledgeBatch,
  KnowledgeKind,
  PublicKnowledgeEditorial,
} from '@/lib/knowledge/editorial';

export function useKnowledgeEditorialActions() {
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: async ({
      action,
      id,
      payload = {},
    }: {
      action: string;
      id: string;
      payload?: Record<string, unknown>;
    }) => {
      const { data, error } = await untypedRpc<{ ok?: boolean; error?: string }>(
        'knowledge_editorial_action',
        { p_action: action, p_id: id, p_payload: payload },
      );
      if (error || data?.ok === false)
        throw new Error(error?.message ?? data?.error ?? 'Publication failed');
      return data;
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['knowledge-editorial'] }),
  });
  const worker = useMutation({
    mutationFn: async ({
      action,
      id,
    }: {
      action: 'generate' | 'validate' | 'sweep';
      id: string;
    }) => {
      const { data, error } = await supabase.functions.invoke('knowledge-editorial', {
        body: { action, id },
      });
      if (error || data?.error) throw new Error(data?.error ?? error?.message);
      return data;
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['knowledge-editorial'] }),
  });
  return { action, worker };
}

export function useKnowledgeEditorial(scope: { kind: KnowledgeKind; entityId: string }) {
  const mutations = useKnowledgeEditorialActions();
  const query = useQuery({
    queryKey: ['knowledge-editorial', 'record', scope.kind, scope.entityId],
    enabled: Boolean(scope.entityId),
    queryFn: async () => {
      const entries = await untypedFrom('knowledge_editorial_entries')
        .select('*')
        .eq('entity_type', scope.kind)
        .eq('entity_id', scope.entityId);
      if (entries.error) throw new Error(entries.error.message);
      const entry = entries.data?.[0] as unknown as KnowledgeEntry | undefined;
      if (!entry) return { entries: [], proposals: [], batches: [], events: [] };
      const [proposals, batches, events] = await Promise.all([
        untypedFrom('knowledge_editorial_proposals')
          .select('*')
          .eq('entry_id', entry.id)
          .order('created_at', { ascending: false }),
        untypedFrom('knowledge_editorial_batches').select('*').eq('id', entry.batch_id),
        untypedFrom('knowledge_editorial_events')
          .select('proposal_id,detail,created_at')
          .eq('batch_id', entry.batch_id)
          .eq('action', 'worker_error')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);
      for (const response of [proposals, batches, events])
        if (response.error) throw new Error(response.error.message);
      return {
        entries: [entry],
        proposals: proposals.data as unknown as KnowledgeProposal[],
        batches: batches.data as unknown as KnowledgeBatch[],
        events: events.data as unknown as {
          proposal_id: string;
          detail: { reason: string };
          created_at: string;
        }[],
      };
    },
  });
  return { ...query, ...mutations };
}
export function usePublicKnowledgeEditorial(kind: KnowledgeKind, ids: string[]) {
  const stableIds = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ['knowledge-public-editorial', kind, stableIds],
    enabled: stableIds.length > 0,
    queryFn: async () => {
      const rows: PublicKnowledgeEditorial[] = [];
      for (let i = 0; i < stableIds.length; i += 100) {
        const { data, error } = await untypedRpc<PublicKnowledgeEditorial[]>(
          'knowledge_public_editorial',
          { p_kind: kind, p_ids: stableIds.slice(i, i + 100) },
        );
        if (error) throw new Error(error.message);
        rows.push(...(data ?? []));
      }
      return rows;
    },
    staleTime: 60_000,
    retry: false,
  });
}
