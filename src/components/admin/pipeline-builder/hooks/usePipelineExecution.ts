import { useEffect, useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { isBaseNode, type AppNode, type NodeRunStatus } from '../types';

interface NodeState {
  status: NodeRunStatus;
  started_at?: string;
  completed_at?: string;
  items_in: number;
  items_out: number;
  error?: string;
  duration_ms?: number;
}

interface PipelineRunUpdate {
  id: string;
  status: string;
  node_states: Record<string, NodeState>;
  items_total: number;
  items_processed: number;
  items_succeeded: number;
  items_failed: number;
}

const TERMINAL = ['completed', 'failed', 'cancelled'];

/**
 * Poll a pipeline run and overlay per-node status badges onto the React Flow
 * canvas nodes. Polled, not Realtime: pipeline_runs was dropped from the
 * supabase_realtime publication because its write volume dominated Realtime's
 * WAL decoding for one admin screen. react-query pauses the interval while the
 * tab is hidden and it stops once the run reaches a terminal status.
 */
export function usePipelineExecution(
  activeRunId: string | null,
  setNodes: (updater: (nodes: AppNode[]) => AppNode[]) => void,
) {
  const queryClient = useQueryClient();
  // Run whose overlay the user cleared; its polls no longer repaint the canvas.
  const [clearedRunId, setClearedRunId] = useState<string | null>(null);
  const applyNodeStates = useCallback(
    (nodeStates: Record<string, NodeState>) => {
      setNodes((currentNodes) =>
        currentNodes.map((node) => {
          if (!isBaseNode(node)) return node; // only base nodes carry run state
          const state = nodeStates[node.id];
          if (!state) return node;

          return {
            ...node,
            data: {
              ...node.data,
              status: state.status,
              itemsOut: state.items_out,
              itemsIn: state.items_in,
              durationMs: state.duration_ms,
              errorMessage: state.error,
            },
          };
        }),
      );
    },
    [setNodes],
  );

  const clearOverlay = useCallback(() => {
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        isBaseNode(node)
          ? {
              ...node,
              data: {
                ...node.data,
                status: undefined,
                itemsOut: undefined,
                itemsIn: undefined,
                durationMs: undefined,
                errorMessage: undefined,
              },
            }
          : node,
      ),
    );
    setClearedRunId(activeRunId);
  }, [setNodes, activeRunId]);

  const { data: run } = useQuery({
    queryKey: ['pipeline-run-overlay', activeRunId],
    enabled: !!activeRunId,
    queryFn: async () => {
      const { data, error } = await untypedFrom('pipeline_runs')
        .select('id,status,node_states,items_total,items_processed,items_succeeded,items_failed')
        .eq('id', activeRunId as string)
        .single();
      if (error) throw error;
      return data as unknown as PipelineRunUpdate;
    },
    refetchInterval: (query) =>
      TERMINAL.includes(query.state.data?.status ?? '') ? false : 10_000,
  });

  const live = !!activeRunId && run?.id === activeRunId && clearedRunId !== activeRunId;
  const runStatus = live ? run.status : null;

  useEffect(() => {
    if (!live || !run) return;
    applyNodeStates(run.node_states ?? {});
    if (TERMINAL.includes(run.status)) {
      queryClient.invalidateQueries({ queryKey: ['pipeline-runs'] });
      queryClient.invalidateQueries({ queryKey: ['staging-stats'] });
    }
  }, [live, run, applyNodeStates, queryClient]);

  return { runStatus, clearOverlay };
}
