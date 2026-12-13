import { useMemo } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MarkerType,
  type Edge,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import StageNode, { type StageFlowNode } from './StageNode';
import {
  STAGES,
  STAGE_EDGES,
  type ProcessMetrics,
  type StageId,
  type StageSummary,
} from './processMapModel';
import { GRAPH_STROKE } from '@/components/admin/content-graph/contentGraphMeta';

const nodeTypes = { stage: StageNode } satisfies NodeTypes;
const byId = new Map(STAGES.map((s) => [s.id, s]));

/** Pick the facing sides so edges never cut through their own nodes. */
function handles(source: StageId, target: StageId) {
  const a = byId.get(source)!;
  const b = byId.get(target)!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: 'sRight', targetHandle: 'tLeft' }
      : { sourceHandle: 'sLeft', targetHandle: 'tRight' };
  }
  return dy >= 0
    ? { sourceHandle: 'sBottom', targetHandle: 'tTop' }
    : { sourceHandle: 'sTop', targetHandle: 'tBottom' };
}

interface Props {
  summaries: Record<StageId, StageSummary>;
  metrics: ProcessMetrics;
  totals: { active: number; failing: number; off: number; lastRunAt: string | null };
  selected: StageId | null;
  onSelect: (id: StageId | null) => void;
}

function Inner({ summaries, metrics, totals, selected, onSelect }: Props) {
  const nodes = useMemo<StageFlowNode[]>(
    () =>
      STAGES.map((s) => {
        // The schedule node stands for the whole registry.
        const sum = s.id === 'schedule' ? { ...totals, recentlyActive: true } : summaries[s.id];
        return {
          id: s.id,
          type: 'stage' as const,
          position: { x: s.x, y: s.y },
          draggable: false,
          data: {
            label: s.label,
            short: s.short,
            icon: s.icon,
            metric: s.metric?.(metrics) ?? null,
            active: sum.active,
            failing: sum.failing,
            off: sum.off,
            lastRunAt: sum.lastRunAt,
            recentlyActive: sum.recentlyActive,
            selected: s.id === selected,
          },
        };
      }),
    [summaries, metrics, totals, selected],
  );

  const edges = useMemo<Edge[]>(
    () =>
      STAGE_EDGES.map((e) => {
        const target = byId.get(e.target)!;
        const backlog = target.metric?.(metrics)?.value ?? 0;
        // Animated = something is actually moving along this edge right now.
        const animated = summaries[e.source]?.recentlyActive || backlog > 0;
        const touchesSelection = selected === e.source || selected === e.target;
        return {
          id: `${e.source}->${e.target}`,
          source: e.source,
          target: e.target,
          ...handles(e.source, e.target),
          type: 'smoothstep',
          label: e.label,
          animated,
          markerEnd: { type: MarkerType.ArrowClosed, color: GRAPH_STROKE },
          labelStyle: { fontSize: 11 },
          style: {
            stroke: GRAPH_STROKE,
            strokeWidth: touchesSelection ? 2.5 : 1.5,
            strokeDasharray: e.loop ? '6 4' : undefined,
            opacity: selected && !touchesSelection ? 0.25 : 0.85,
          },
        } satisfies Edge;
      }),
    [metrics, summaries, selected],
  );

  return (
    <ReactFlow<StageFlowNode>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={(_, node) => onSelect(node.id as StageId)}
      onPaneClick={() => onSelect(null)}
      fitView
      fitViewOptions={{ padding: 0.15 }}
      nodesConnectable={false}
      deleteKeyCode={null}
      minZoom={0.2}
      maxZoom={1.6}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={18} size={1} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export default function ProcessMapCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}
