import { plainSchedule } from '@/components/admin/process-map/describeAutomation';
import { useMemo, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom, untypedSupabase } from '@/integrations/supabase/untyped';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import {
  Activity,
  AlertTriangle,
  CheckCircle,
  Play,
  Workflow,
  GitBranch,
  Search,
} from '@/components/icons';
import { AdminStatTile } from '@/components/admin/primitives/AdminStatTile';
import {
  useUnifiedPipelineOverview,
  usePipelineRunCounts24h,
  useCircuitBreakers,
  type UnifiedPipelineRow,
} from '../hooks/usePipelineHistory';
import {
  AdminSimpleTable,
  type AdminSimpleColumn,
} from '@/components/admin/primitives/AdminSimpleTable';

type Filter = 'all' | 'pipelines' | 'workflows' | 'failing' | 'disabled';

const statusClass: Record<string, string> = {
  queued: 'bg-muted text-muted-foreground',
  running: 'bg-muted text-foreground',
  completed: 'bg-muted text-foreground',
  failed: 'bg-destructive/10 dark:bg-destructive/40 text-destructive',
  cancelled: 'bg-muted text-foreground',
  paused: 'bg-muted text-foreground',
};

function humanSchedule(cron: string | null): string {
  if (!cron) return 'Manual';
  const plain = plainSchedule(cron) ?? cron;
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

function StatusDots({ statuses }: { statuses: string[] }) {
  const cells = Array.from({ length: 10 }, (_, i) => statuses[i]);
  return (
    <div className="flex gap-0.5">
      {cells.map((s, i) => {
        const bg =
          s === 'completed'
            ? 'bg-foreground'
            : s === 'failed'
              ? 'bg-destructive'
              : s === 'running'
                ? 'bg-foreground'
                : s
                  ? 'bg-muted-foreground'
                  : 'bg-muted';
        return (
          <Tooltip key={i}>
            <TooltipTrigger asChild>
              <div className={`w-[8px] h-[14px] rounded-badge ${bg}`} />
            </TooltipTrigger>
            <TooltipContent className="text-xs">{s || 'no run'}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

export default function OverviewTab() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: rows, isLoading, isError, refetch } = useUnifiedPipelineOverview();
  const { data: counts24h } = usePipelineRunCounts24h();
  const { data: circuitBreakers } = useCircuitBreakers();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const openCircuits = circuitBreakers?.filter((cb) => cb.state === 'open').length || 0;
  const activeCount = rows?.filter((r) => r.is_enabled && !r.is_template).length || 0;
  const failingCount =
    rows?.filter((r) => r.is_enabled && !r.is_template && r.last_run_status === 'failed').length ||
    0;
  const pipelineCount = rows?.filter((r) => r.kind === 'pipeline').length || 0;
  const workflowCount = rows?.filter((r) => r.kind === 'workflow').length || 0;

  const toggleEnabled = useMutation({
    mutationFn: async ({ row, enabled }: { row: UnifiedPipelineRow; enabled: boolean }) => {
      const table = row.kind === 'pipeline' ? 'pipeline_definitions' : 'workflow_definitions';
      const { error } = await untypedFrom(table).update({ is_enabled: enabled }).eq('id', row.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['unified-pipeline-overview'] }),
    onError: (e: Error) => toast.error(`Toggle failed: ${e.message}`),
  });

  const runNow = useMutation({
    mutationFn: async (row: UnifiedPipelineRow) => {
      if (row.kind === 'pipeline') {
        const endpoint =
          row.name === 'weekly-data-source-sync'
            ? 'pipeline-weekly-source-sync'
            : 'pipeline-executor';
        const { error } = await supabase.functions.invoke(endpoint, {
          body: { pipeline_id: row.id, triggered_by: 'manual-overview' },
        });
        if (error) throw error;
      } else {
        const { error } = await untypedSupabase.rpc('admin_enqueue_workflow', {
          p_workflow_name: row.name,
        });
        if (error) throw error;
      }
    },
    onSuccess: (_, row) => {
      toast.success(`Started: ${row.display_name || row.name}`);
      setTimeout(() => qc.invalidateQueries({ queryKey: ['unified-pipeline-overview'] }), 1500);
    },
    onError: (e: Error) => toast.error(`Run failed: ${e.message}`),
  });

  const filtered = useMemo(() => {
    if (!rows) return [];
    return rows.filter((r) => {
      if (filter === 'pipelines' && r.kind !== 'pipeline') return false;
      if (filter === 'workflows' && r.kind !== 'workflow') return false;
      if (
        filter === 'failing' &&
        (!r.is_enabled || r.is_template || r.last_run_status !== 'failed')
      )
        return false;
      if (filter === 'disabled' && r.is_enabled) return false;
      if (
        search &&
        !`${r.name} ${r.display_name || ''}`.toLowerCase().includes(search.toLowerCase())
      )
        return false;
      return true;
    });
  }, [rows, filter, search]);

  const openRow = (row: UnifiedPipelineRow) => {
    if (row.kind === 'pipeline') navigate(`/admin/automation/pipelines?pipeline=${row.name}`);
    else navigate(`/admin/automation/pipelines?tab=monitor&workflow=${row.name}`);
  };

  const FilterButton = ({
    value,
    label,
    count,
  }: {
    value: Filter;
    label: string;
    count?: number;
  }) => (
    <button
      onClick={() => setFilter(value)}
      className={`text-xs px-4 py-1 rounded-badge border transition-colors capitalize ${
        filter === value
          ? 'bg-primary text-primary-foreground border-primary'
          : 'bg-background text-muted-foreground border-border hover:bg-accent'
      }`}
    >
      {label}
      {count != null && <span className="ml-1 font-semibold">{count}</span>}
    </button>
  );

  const columns: AdminSimpleColumn<UnifiedPipelineRow>[] = [
    {
      key: 'kind',
      header: 'Kind',
      width: 'xs',
      cellClassName: 'py-2.5 align-top',
      render: (row) => (
        <Badge variant="outline" className="text-2xs px-1.5 py-0 gap-1">
          {row.kind === 'pipeline' ? (
            <GitBranch className="h-2.5 w-2.5" />
          ) : (
            <Workflow className="h-2.5 w-2.5" />
          )}
          {row.kind}
        </Badge>
      ),
    },
    {
      key: 'name',
      header: 'Name',
      cellClassName: 'py-2.5 align-top',
      render: (row) => (
        <>
          <button
            onClick={() => openRow(row)}
            className="text-primary font-medium hover:underline text-left"
          >
            {row.display_name || row.name}
          </button>
          {row.is_template && (
            <Badge variant="outline" className="ml-2 text-3xs px-1 py-0">
              Template
            </Badge>
          )}
          <div
            className="text-xs2 text-muted-foreground font-mono truncate max-w-[320px]"
            title={row.name}
          >
            {row.name}
          </div>
        </>
      ),
    },
    {
      key: 'schedule',
      header: 'Schedule',
      width: 'md',
      cellClassName: 'py-2.5 align-top text-xs text-muted-foreground',
      render: (row) => (
        <span title={row.schedule || 'manual'}>
          {row.schedule_label || humanSchedule(row.schedule)}
        </span>
      ),
    },
    {
      key: 'last_run',
      header: 'Last run',
      width: 'sm',
      cellClassName: 'py-2.5 align-top text-xs text-muted-foreground',
      render: (row) => (
        <div>
          <span title={row.last_run_at ? new Date(row.last_run_at).toISOString() : ''}>
            {row.last_run_at
              ? formatDistanceToNow(new Date(row.last_run_at), { addSuffix: true })
              : '—'}
          </span>
          {row.last_run_error && (
            <p className="mt-1 break-words text-destructive">{row.last_run_error}</p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 'sm',
      cellClassName: 'py-2.5 align-top',
      render: (row) =>
        row.last_run_status ? (
          <Badge
            variant="outline"
            className={`text-2xs px-2 py-0 ${statusClass[row.last_run_status] || ''}`}
          >
            {row.last_run_status}
          </Badge>
        ) : (
          <span className="text-xs2 text-muted-foreground">never</span>
        ),
    },
    {
      key: 'last_10',
      header: 'Last 10',
      width: 'lg',
      cellClassName: 'py-2.5 align-top',
      render: (row) => (
        <div className="flex flex-col gap-1">
          <StatusDots statuses={row.recent_statuses} />
          <span className="text-2xs text-muted-foreground">
            {row.recent_total_count > 0
              ? `${row.recent_success_count}/${row.recent_total_count} ok`
              : 'no runs'}
          </span>
        </div>
      ),
    },
    {
      key: 'items',
      header: 'Items',
      width: 'sm',
      cellClassName: 'py-2.5 align-top text-xs tabular-nums',
      render: (row) =>
        row.last_items_total != null && row.last_items_total > 0 ? (
          <>
            <span className="text-foreground font-semibold">{row.last_items_succeeded ?? 0}</span>
            <span className="text-muted-foreground">/{row.last_items_total}</span>
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'enabled',
      header: 'Enabled',
      width: 'xs',
      cellClassName: 'py-2.5 align-top',
      render: (row) => (
        <Switch
          aria-label={`Enable ${row.display_name || row.name}`}
          checked={row.is_enabled}
          onCheckedChange={(enabled) => toggleEnabled.mutate({ row, enabled })}
        />
      ),
    },
    {
      key: 'actions',
      header: null,
      width: 'sm',
      cellClassName: 'py-2.5 align-top',
      render: (row) => (
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          disabled={runNow.isPending || !row.is_enabled}
          onClick={() => runNow.mutate(row)}
        >
          {runNow.isPending && runNow.variables?.id === row.id ? (
            <TrackLoader size={12} className="mr-1" />
          ) : (
            <Play className="h-3 w-3 mr-1" />
          )}
          Run
        </Button>
      ),
    },
  ];

  if (isError)
    return (
      <div role="alert">
        Could not load pipeline history.{' '}
        <Button variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex flex-col gap-6">
        {/* Stat cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <AdminStatTile
            icon={Activity}
            iconClassName="text-primary"
            value={activeCount}
            label="Active definitions"
          />
          <AdminStatTile
            icon={CheckCircle}
            iconClassName="text-foreground"
            value={counts24h?.total ?? '—'}
            label="Runs in last 24h"
          />
          <AdminStatTile
            icon={AlertTriangle}
            iconClassName={failingCount > 0 ? 'text-destructive' : 'text-muted-foreground'}
            value={failingCount}
            label="Active · last run failed"
            alert={failingCount > 0}
          />
          <AdminStatTile
            icon={AlertTriangle}
            iconClassName={openCircuits > 0 ? 'text-destructive' : 'text-foreground'}
            value={openCircuits}
            label="Open circuits"
            alert={openCircuits > 0}
          />
        </div>

        {openCircuits > 0 && (
          <p className="text-xs text-muted-foreground">
            Open circuits stay listed after cooldown until another request tests recovery.
          </p>
        )}

        {/* Dedup pointer — the old dedup / geo-review tabs moved to the inbox. */}
        <div className="flex flex-wrap items-center gap-2 rounded-element bg-muted p-2 text-xs text-muted-foreground">
          <GitBranch className="h-3.5 w-3.5" />
          <span>
            Dedup decisions →{' '}
            <Link to="/admin?queue=dedup-review" className="underline text-foreground">
              Review queue
            </Link>
          </span>
        </div>

        {/* Filter + search */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* eslint-disable-next-line react-hooks/static-components -- component-like reference resolved from a registry/factory; not redefined per render despite the rule's heuristic. */}
          <FilterButton value="all" label="all" count={rows?.length} />
          {/* eslint-disable-next-line react-hooks/static-components -- component-like reference resolved from a registry/factory; not redefined per render despite the rule's heuristic. */}
          <FilterButton value="pipelines" label="pipelines" count={pipelineCount} />
          {/* eslint-disable-next-line react-hooks/static-components -- component-like reference resolved from a registry/factory; not redefined per render despite the rule's heuristic. */}
          <FilterButton value="workflows" label="workflows" count={workflowCount} />
          {/* eslint-disable-next-line react-hooks/static-components -- component-like reference resolved from a registry/factory; not redefined per render despite the rule's heuristic. */}
          <FilterButton value="failing" label="failing" count={failingCount} />
          {/* eslint-disable-next-line react-hooks/static-components -- component-like reference resolved from a registry/factory; not redefined per render despite the rule's heuristic. */}
          <FilterButton value="disabled" label="disabled" />
          <div className="relative ml-auto w-60">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search by name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Table */}
        <div className="rounded-element bg-muted overflow-hidden">
          <AdminSimpleTable
            caption="Pipeline and workflow definitions"
            columns={columns}
            rows={filtered}
            rowKey={(row) => `${row.kind}-${row.id}`}
            isLoading={isLoading}
            emptyNoun="definitions"
            filtered={(rows?.length ?? 0) > 0}
            onResetFilters={() => {
              setFilter('all');
              setSearch('');
            }}
            rowClassName={() => 'border-border/40 hover:bg-muted/30 transition-colors'}
          />
          {!isLoading && rows && (
            <div className="px-4 py-1.5 border-t border-border text-xs2 text-muted-foreground">
              Showing {filtered.length} of {rows.length} definitions
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
