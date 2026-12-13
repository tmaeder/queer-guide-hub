import { memo } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { formatDistanceToNowStrict } from 'date-fns';
import type { LucideIcon } from '@/components/icons';
import type { StageMetric } from './processMapModel';

export type StageNodeData = {
  label: string;
  short: string;
  icon: LucideIcon;
  metric: StageMetric | null;
  active: number;
  failing: number;
  off: number;
  lastRunAt: string | null;
  recentlyActive: boolean;
  selected: boolean;
};
export type StageFlowNode = Node<StageNodeData, 'stage'>;

const nf = new Intl.NumberFormat('en-US');
const handleClass = '!opacity-0 !pointer-events-none';

function StageNode({ data: d }: NodeProps<StageFlowNode>) {
  const Icon = d.icon;
  const hasAutomations = d.active + d.off > 0;
  return (
    <div
      className={`w-60 cursor-pointer overflow-hidden rounded-element border bg-card transition-colors hover:border-foreground/50 ${
        d.failing > 0 ? 'border-destructive' : 'border-border'
      } ${d.selected ? 'ring-2 ring-ring' : ''}`}
      data-testid="process-stage-node"
    >
      {(['Top', 'Bottom', 'Left', 'Right'] as const).map((side) => (
        <Handle
          key={`t${side}`}
          id={`t${side}`}
          type="target"
          position={Position[side]}
          className={handleClass}
          isConnectable={false}
        />
      ))}
      {(['Top', 'Bottom', 'Left', 'Right'] as const).map((side) => (
        <Handle
          key={`s${side}`}
          id={`s${side}`}
          type="source"
          position={Position[side]}
          className={handleClass}
          isConnectable={false}
        />
      ))}

      <div className="flex items-center gap-2 px-4 pt-2.5">
        <Icon size={16} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-13 font-bold leading-tight">{d.label}</span>
        {d.recentlyActive && (
          <span
            className="flex items-center gap-1 text-2xs text-muted-foreground"
            title="An automation in this stage ran in the last 15 minutes"
          >
            <span
              className="size-1.5 rounded-full bg-foreground motion-safe:animate-pulse"
              aria-hidden="true"
            />
            live
          </span>
        )}
      </div>
      <p className="px-4 text-xs2 leading-snug text-muted-foreground">{d.short}</p>

      {d.metric && (
        <div className="px-4 pt-2">
          <span className="text-title font-bold tabular-nums">{nf.format(d.metric.value)}</span>{' '}
          <span className="text-xs2 text-muted-foreground">{d.metric.label}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4 pb-2.5 pt-1.5 text-2xs text-muted-foreground">
        {hasAutomations ? (
          <>
            <span className="tabular-nums">{d.active} active</span>
            {d.failing > 0 && (
              <span className="font-medium tabular-nums text-destructive">
                ⚠ {d.failing} failing
              </span>
            )}
            {d.off > 0 && <span className="tabular-nums">{d.off} off</span>}
            {d.lastRunAt && (
              <span>· {formatDistanceToNowStrict(new Date(d.lastRunAt), { addSuffix: true })}</span>
            )}
          </>
        ) : (
          <span>No automations of its own</span>
        )}
      </div>
    </div>
  );
}

export default memo(StageNode);
