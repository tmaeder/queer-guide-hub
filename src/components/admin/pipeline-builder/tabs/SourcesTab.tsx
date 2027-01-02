import { lazy, Suspense, useState, useMemo } from 'react';
import { sourceHealth } from '@/lib/adminDataSources';
import { Link } from 'react-router';
import { formatDistanceToNow } from 'date-fns';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { Power, AlertTriangle, CheckCircle, Clock, Search } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import {
  AdminSimpleTable,
  type AdminSimpleColumn,
} from '@/components/admin/primitives/AdminSimpleTable';

const IngestionSourcesManager = lazy(() =>
  import('@/components/admin/IngestionSourcesManager').then((m) => ({
    default: m.IngestionSourcesManager,
  })),
);
const NewsSourcesManager = lazy(() =>
  import('@/components/admin/NewsSourcesManager').then((m) => ({ default: m.NewsSourcesManager })),
);
const ApiKeysManager = lazy(() =>
  import('@/components/admin/ApiKeysManager').then((m) => ({ default: m.ApiKeysManager })),
);

const panelFallback = (
  <div className="p-4 space-y-2">
    <Skeleton className="h-6 w-48" />
    <Skeleton className="h-32 w-full" />
  </div>
);

interface ScrapeSource {
  id: string;
  slug: string;
  name: string;
  url: string | null;
  target_table: string | null;
  content_type: string | null;
  schedule_cron: string | null;
  schedule_interval_hours: number | null;
  is_enabled: boolean;
  priority: number;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  total_runs: number;
  total_items_fetched: number;
  consecutive_failures: number;
}

type StatusKey = 'healthy' | 'stale' | 'failing' | 'disabled' | 'never';
type HealthFilter = 'all' | StatusKey;
type SourceRow = ScrapeSource & { _status: ReturnType<typeof statusFor> };

function statusFor(s: ScrapeSource): {
  key: StatusKey;
  icon: React.ComponentType<{ className?: string }>;
  className: string;
  label: string;
} {
  const health = sourceHealth({
    enabled: s.is_enabled,
    autoPaused: false,
    lastError: s.last_error,
    failures: s.consecutive_failures,
    lastSuccess: s.last_success_at,
    intervalHours: s.schedule_interval_hours,
  });
  if (health === 'disabled')
    return { key: 'disabled', icon: Power, className: 'text-muted-foreground', label: 'disabled' };
  if (health === 'failing')
    return {
      key: 'failing',
      icon: AlertTriangle,
      className: 'text-destructive',
      label: s.consecutive_failures > 1 ? `${s.consecutive_failures} failures` : 'Last run failed',
    };
  if (health === 'never' || !s.last_success_at)
    return {
      key: 'never',
      icon: Clock,
      className: 'text-muted-foreground',
      label: 'No successful run',
    };
  const hrs = (Date.now() - new Date(s.last_success_at).getTime()) / 3_600_000;
  if (health === 'stale')
    return {
      key: 'stale',
      icon: AlertTriangle,
      className: 'text-foreground',
      label: `stale ${Math.round(hrs)}h`,
    };
  return { key: 'healthy', icon: CheckCircle, className: 'text-foreground', label: 'healthy' };
}

export default function SourcesTab() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<HealthFilter>('all');

  const {
    data: sources,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['scrape-sources'],
    queryFn: async () => {
      const { data, error } = await untypedFrom('scrape_sources')
        .select('*')
        .order('priority', { ascending: false })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as ScrapeSource[];
    },
    refetchInterval: 30_000,
  });

  const toggle = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const { error } = await untypedFrom('scrape_sources')
        .update({ is_enabled: enabled })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scrape-sources'] }),
    onError: (e: Error) => toast.error(`Toggle failed: ${e.message}`),
  });

  const bulkToggle = useMutation({
    mutationFn: async ({ ids, enabled }: { ids: string[]; enabled: boolean }) => {
      const { error } = await untypedFrom('scrape_sources')
        .update({ is_enabled: enabled })
        .in('id', ids);
      if (error) throw error;
    },
    onSuccess: (_, { ids, enabled }) => {
      qc.invalidateQueries({ queryKey: ['scrape-sources'] });
      toast.success(`${enabled ? 'Enabled' : 'Disabled'} ${ids.length} sources`);
    },
    onError: (e: Error) => toast.error(`Bulk toggle failed: ${e.message}`),
  });

  const { filtered, counts } = useMemo(() => {
    const counts = { all: 0, healthy: 0, stale: 0, failing: 0, disabled: 0, never: 0 };
    const result: Array<ScrapeSource & { _status: ReturnType<typeof statusFor> }> = [];
    for (const s of sources || []) {
      const st = statusFor(s);
      counts.all++;
      counts[st.key]++;
      if (filter !== 'all' && st.key !== filter) continue;
      if (search) {
        const q = search.toLowerCase();
        if (
          !s.name.toLowerCase().includes(q) &&
          !s.slug.toLowerCase().includes(q) &&
          !(s.target_table || '').toLowerCase().includes(q)
        )
          continue;
      }
      result.push({ ...s, _status: st });
    }
    return { filtered: result, counts };
  }, [sources, search, filter]);

  const columns: AdminSimpleColumn<SourceRow>[] = [
    {
      key: 'source',
      header: 'Source',
      cellClassName: 'py-2.5 align-top',
      render: (s) => (
        <>
          <div className="font-medium truncate max-w-[240px]" title={s.name}>
            {s.name}
          </div>
          <div className="text-xs2 text-muted-foreground font-mono truncate max-w-[240px]">
            {s.slug}
          </div>
        </>
      ),
    },
    {
      key: 'target',
      header: 'Target',
      cellClassName: 'py-2.5 align-top',
      render: (s) =>
        s.target_table ? (
          <Badge variant="outline" className="text-2xs px-1.5 py-0 font-mono">
            {s.target_table}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'health',
      header: 'Health',
      cellClassName: 'py-2.5 align-top',
      render: (s) => {
        const StIcon = s._status.icon;
        return (
          <>
            <div className={`flex items-center gap-1.5 text-xs ${s._status.className}`}>
              <StIcon className="h-3 w-3" />
              {s._status.label}
            </div>
            {s.last_error && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="text-2xs text-destructive mt-1 truncate max-w-[280px] cursor-help">
                    {s.last_error}
                  </div>
                </TooltipTrigger>
                <TooltipContent className="text-xs max-w-[400px] whitespace-pre-wrap">
                  {s.last_error}
                </TooltipContent>
              </Tooltip>
            )}
          </>
        );
      },
    },
    {
      key: 'last_success',
      header: 'Last success',
      cellClassName: 'py-2.5 align-top text-xs2 text-muted-foreground',
      render: (s) => (
        <span title={s.last_success_at ? new Date(s.last_success_at).toISOString() : ''}>
          {s.last_success_at
            ? formatDistanceToNow(new Date(s.last_success_at), { addSuffix: true })
            : '—'}
        </span>
      ),
    },
    {
      key: 'last_run',
      header: 'Last run',
      cellClassName: 'py-2.5 align-top text-xs2 text-muted-foreground',
      render: (s) => (
        <span title={s.last_run_at ? new Date(s.last_run_at).toISOString() : ''}>
          {s.last_run_at ? formatDistanceToNow(new Date(s.last_run_at), { addSuffix: true }) : '—'}
        </span>
      ),
    },
    {
      key: 'runs_items',
      header: 'Runs / Items',
      cellClassName: 'py-2.5 align-top text-xs tabular-nums',
      render: (s) => (
        <>
          <span className="text-foreground">{s.total_runs}</span>
          <span className="text-muted-foreground"> / </span>
          <span className="text-muted-foreground">{s.total_items_fetched}</span>
        </>
      ),
    },
    {
      key: 'schedule',
      header: 'Schedule',
      cellClassName: 'py-2.5 align-top text-xs2 text-muted-foreground font-mono',
      render: (s) =>
        s.schedule_cron ??
        (s.schedule_interval_hours ? `Every ${s.schedule_interval_hours}h` : '—'),
    },
    {
      key: 'actions',
      header: null,
      cellClassName: 'py-2.5 align-top',
      render: (s) => (
        <Button
          size="sm"
          variant={s.is_enabled ? 'outline' : 'default'}
          className="h-7 text-xs"
          onClick={() => toggle.mutate({ id: s.id, enabled: !s.is_enabled })}
          disabled={toggle.isPending}
        >
          {s.is_enabled ? 'Disable' : 'Enable'}
        </Button>
      ),
    },
  ];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 text-sm">
          <p>Search and manage all registered sources in one list.</p>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/automation/sources">Open Data sources</Link>
          </Button>
        </div>
        <div className="rounded-element bg-muted overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center gap-2 flex-wrap">
            <div className="font-semibold text-sm">Ingest Sources</div>
            <Badge variant="outline" className="text-2xs px-1.5 py-0">
              {counts.all} total · {counts.healthy} healthy
            </Badge>

            <div className="relative flex-1 max-w-xs ml-2">
              <Search className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, slug, or target..."
                className="h-7 pl-6 text-xs"
              />
            </div>

            <div className="flex gap-1 flex-wrap">
              {(['all', 'healthy', 'stale', 'failing', 'disabled', 'never'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`text-2xs px-2 py-0.5 rounded-badge border transition-colors ${
                    filter === f
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground border-border hover:bg-accent'
                  }`}
                >
                  {f}
                  {counts[f] > 0 && <span className="ml-1 font-semibold">{counts[f]}</span>}
                </button>
              ))}
            </div>

            {filter !== 'all' && filtered.length > 1 && (
              <div className="ml-auto flex gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() =>
                    bulkToggle.mutate({ ids: filtered.map((s) => s.id), enabled: true })
                  }
                  disabled={bulkToggle.isPending}
                >
                  Enable all ({filtered.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => {
                    if (window.confirm(`Disable ${filtered.length} sources?`)) {
                      bulkToggle.mutate({ ids: filtered.map((s) => s.id), enabled: false });
                    }
                  }}
                  disabled={bulkToggle.isPending}
                >
                  Disable all
                </Button>
              </div>
            )}
          </div>

          {isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-4 p-4">
              <p className="text-sm text-destructive">Could not load the source registry.</p>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <AdminSimpleTable
              caption="Ingest sources"
              stickyHeader
              className="max-h-[600px] overflow-y-auto"
              columns={columns}
              rows={filtered}
              rowKey={(s) => s.id}
              isLoading={isLoading}
              emptyNoun="sources"
              filtered={counts.all > 0}
              onResetFilters={() => {
                setFilter('all');
                setSearch('');
              }}
              rowClassName={() => 'border-border/40 hover:bg-muted/30 transition-colors'}
            />
          )}

          {!isLoading && !isError && (
            <div className="px-4 py-1.5 border-t border-border text-xs2 text-muted-foreground">
              Showing {filtered.length} of {counts.all} sources
            </div>
          )}
        </div>

        <Suspense fallback={panelFallback}>
          <IngestionSourcesManager />
        </Suspense>
        <Suspense fallback={panelFallback}>
          <NewsSourcesManager />
        </Suspense>
        <Suspense fallback={panelFallback}>
          <ApiKeysManager />
        </Suspense>
      </div>
    </TooltipProvider>
  );
}
