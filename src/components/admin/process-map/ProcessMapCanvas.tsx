import { memo, useMemo } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MarkerType,
  type Edge,
  type SmoothStepEdge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import StageNode, { NODE_W, type StageFlowNode } from './StageNode';
import {
  LANES,
  STAGES,
  STAGE_EDGES,
  type ProcessMetrics,
  type Side,
  type StageEdgeDef,
  type StageId,
  type StageSummary,
} from './processMapModel';
import { GRAPH_STROKE } from '@/components/admin/content-graph/contentGraphMeta';

/* Grid → pixels. A lane is one row; its label sits in the top padding. */
const COL = NODE_W + 56;
const ROW = 236;
const LANE_PAD_TOP = 34;
const LANE_PAD_X = 24;
const COLS = 5;

type LaneFlowNode = Node<{ label: string; index: number }, 'lane'>;

const LaneNode = memo(function LaneNode({ data }: NodeProps<LaneFlowNode>) {
  return (
    <div className="pointer-events-none h-full w-full rounded-container border border-border-hairline bg-background/60">
      <span className="absolute left-4 top-2 text-2xs uppercase tracking-wide text-muted-foreground">
        {data.index + 1} · {data.label}
      </span>
    </div>
  );
});

const nodeTypes = { stage: StageNode, lane: LaneNode } satisfies NodeTypes;
const byId = new Map(STAGES.map((s) => [s.id, s]));

/** Rows differ → leave/enter vertically; same row → horizontally. Overrides win. */
function handles(e: StageEdgeDef) {
  const a = byId.get(e.source)!;
  const b = byId.get(e.target)!;
  let from: Side;
  let to: Side;
  if (a.row !== b.row) {
    from = b.row > a.row ? 'Bottom' : 'Top';
    to = b.row > a.row ? 'Top' : 'Bottom';
  } else {
    from = b.col > a.col ? 'Right' : 'Left';
    to = b.col > a.col ? 'Left' : 'Right';
  }
  return { sourceHandle: `s${e.from ?? from}`, targetHandle: `t${e.to ?? to}` };
}

/** Stages directly connected to the selected one, so the rest can fade back. */
function neighbours(id: StageId | null): Set<StageId> | null {
  if (!id) return null;
  const set = new Set<StageId>([id]);
  for (const e of STAGE_EDGES) {
    if (e.source === id) set.add(e.target);
    if (e.target === id) set.add(e.source);
  }
  return set;
}

interface Props {
  summaries: Record<StageId, StageSummary>;
  metrics: ProcessMetrics;
  totals: StageSummary;
  selected: StageId | null;
  onSelect: (id: StageId | null) => void;
}

function Inner({ summaries, metrics, totals, selected, onSelect }: Props) {
  const focus = useMemo(() => neighbours(selected), [selected]);

  const nodes = useMemo<(StageFlowNode | LaneFlowNode)[]>(() => {
    const lanes: LaneFlowNode[] = LANES.map((l, i) => ({
      id: `lane-${l.row}`,
      type: 'lane' as const,
      position: { x: -LANE_PAD_X, y: l.row * ROW },
      data: { label: l.label, index: i },
      style: { width: (COLS - 1) * COL + NODE_W + LANE_PAD_X * 2, height: ROW - 16 },
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: -1,
    }));
    const stages: StageFlowNode[] = STAGES.map((s) => {
      // The schedule node stands for the whole registry.
      const sum = s.id === 'schedule' ? totals : summaries[s.id];
      return {
        id: s.id,
        type: 'stage' as const,
        position: { x: s.col * COL, y: s.row * ROW + LANE_PAD_TOP },
        draggable: false,
        data: {
          label: s.label,
          short: s.short,
          icon: s.icon,
          step: s.step ?? null,
          metric: s.metric?.(metrics) ?? null,
          active: sum.active,
          failing: sum.failing,
          off: sum.off,
          lastRunAt: sum.lastRunAt,
          recentlyActive: sum.recentlyActive,
          selected: s.id === selected,
          dimmed: !!focus && !focus.has(s.id),
        },
      };
    });
    return [...lanes, ...stages];
  }, [summaries, metrics, totals, selected, focus]);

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
          ...handles(e),
          type: 'smoothstep',
          pathOptions: { borderRadius: 12, offset: 18 },
          label: e.label,
          animated,
          markerEnd: { type: MarkerType.ArrowClosed, color: GRAPH_STROKE, width: 16, height: 16 },
          labelStyle: { fontSize: 12, fontWeight: 600 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
          style: {
            stroke: GRAPH_STROKE,
            strokeWidth: touchesSelection ? 3 : 2,
            strokeDasharray: e.loop ? '6 5' : undefined,
            opacity: selected && !touchesSelection ? 0.15 : 0.9,
          },
        } satisfies SmoothStepEdge;
      }),
    [metrics, summaries, selected],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={(_, node) => {
        if (node.type === 'stage') onSelect(node.id as StageId);
      }}
      onPaneClick={() => onSelect(null)}
      fitView
      fitViewOptions={{ padding: 0.06 }}
      nodesConnectable={false}
      deleteKeyCode={null}
      minZoom={0.3}
      maxZoom={1.6}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={20} size={1} />
      <Controls showInteractive={false} orientation="horizontal" />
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
