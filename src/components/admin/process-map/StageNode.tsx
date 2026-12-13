import { memo } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { formatDistanceToNowStrict } from 'date-fns';
import type { LucideIcon } from '@/components/icons';
import type { StageMetric } from './processMapModel';

export const NODE_W = 264;

export type StageNodeData = {
  label: string;
  short: string;
  icon: LucideIcon;
  step: number | null;
  metric: StageMetric | null;
  active: number;
  failing: number;
  off: number;
  lastRunAt: string | null;
  recentlyActive: boolean;
  selected: boolean;
  dimmed: boolean;
};
export type StageFlowNode = Node<StageNodeData, 'stage'>;

const nf = new Intl.NumberFormat('en-US');
const handleClass = '!opacity-0 !pointer-events-none';
const SIDES = ['Top', 'Bottom', 'Left', 'Right'] as const;

function StageNode({ data: d }: NodeProps<StageFlowNode>) {
  const Icon = d.icon;
  const hasAutomations = d.active + d.off > 0;
  return (
    <div
      style={{ width: NODE_W }}
      // outline, not border: container borders are reset globally (no frames on
      // surfaces), so a red border would never paint.
      className={`cursor-pointer rounded-element bg-card shadow-soft transition-opacity hover:outline hover:outline-1 hover:outline-foreground ${
        d.failing > 0 ? 'outline outline-2 outline-destructive' : ''
      } ${d.selected ? 'ring-2 ring-foreground ring-offset-4' : ''} ${d.dimmed ? 'opacity-35' : ''}`}
      data-testid="process-stage-node"
    >
      {SIDES.map((side) => (
        <Handle
          key={`t${side}`}
          id={`t${side}`}
          type="target"
          position={Position[side]}
          className={handleClass}
          isConnectable={false}
        />
      ))}
      <Handle
        id="tBottomR"
        type="target"
        position={Position.Bottom}
        style={{ left: '75%' }}
        className={handleClass}
        isConnectable={false}
      />
      {SIDES.map((side) => (
        <Handle
          key={`s${side}`}
          id={`s${side}`}
          type="source"
          position={Position[side]}
          className={handleClass}
          isConnectable={false}
        />
      ))}

      <div className="flex items-center gap-2 px-4 pt-4">
        {d.step != null ? (
          <span
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs2 font-bold text-background"
            aria-label={`Step ${d.step}`}
          >
            {d.step}
          </span>
        ) : (
          <Icon size={18} className="shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate text-15 font-bold leading-tight">{d.label}</span>
        {d.recentlyActive && (
          <span
            className="flex items-center gap-1 text-2xs text-muted-foreground"
            title="An automation in this step ran in the last 15 minutes"
          >
            <span
              className="size-2 rounded-full bg-foreground motion-safe:animate-pulse"
              aria-hidden="true"
            />
            live
          </span>
        )}
      </div>
      <p className="m-0 px-4 pt-1 text-13 leading-snug text-muted-foreground">{d.short}</p>

      <div className="px-4 pt-2">
        {d.metric ? (
          <>
            <span className="text-title font-bold tabular-nums">{nf.format(d.metric.value)}</span>{' '}
            <span className="text-xs2 text-muted-foreground">{d.metric.label}</span>
          </>
        ) : (
          <span className="text-xs2 text-muted-foreground">&nbsp;</span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border px-4 py-2 text-xs2 text-muted-foreground">
        {hasAutomations ? (
          <>
            <span className="tabular-nums">{d.active} automations</span>
            {d.failing > 0 && (
              <span className="font-bold tabular-nums text-destructive">⚠ {d.failing} failing</span>
            )}
            {d.off > 0 && <span className="tabular-nums">· {d.off} off</span>}
            {d.lastRunAt && (
              <span className="ml-auto">
                {formatDistanceToNowStrict(new Date(d.lastRunAt), { addSuffix: true })}
              </span>
            )}
          </>
        ) : (
          <span>Part of the flow, no own automations</span>
        )}
      </div>
    </div>
  );
}

export default memo(StageNode);
