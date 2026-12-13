/**
 * Automations, in plain language.
 *
 * One row per registered automation: what it does (one sentence), how often,
 * and whether it is healthy. Search and three filters (status, area, step) are
 * kept in the URL so the process map and other pages can deep-link here. The
 * side panel holds the run history and the actions; the technical registry
 * fields (slug, trigger, conditions, action JSON) sit behind "Technical
 * details" instead of leading every row.
 */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Clock,
  FlaskConical,
  Pause,
  Play,
  Search,
  XCircle,
} from '@/components/icons';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { StructuredValueView } from '@/components/cms/fields/structured/StructuredValueView';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useRegisterAdminCommandAction } from '@/components/admin/command-palette/useAdminCommandActions';
import { formatNextFire } from '@/lib/nextCronFire';
import {
  DOMAINS,
  STAGES,
  automationHealth,
  classifyDomain,
  classifyStage,
  targetFromAction,
  type AutomationHealth,
  type DomainId,
  type ProcessAutomation,
  type StageId,
} from '@/components/admin/process-map/processMapModel';
import {
  plainSchedule,
  plainWhat,
  usefulDescription,
} from '@/components/admin/process-map/describeAutomation';

interface AutomationRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  enabled: boolean;
  schedule: string | null;
  last_run_at: string | null;
  last_run_status: string | null;
  consecutive_failures: number;
  auto_pause_threshold: number;
  lifecycle_state: string | null;
  trigger: Record<string, unknown> | null;
  conditions: unknown;
  action: Record<string, unknown> | null;
}

interface RunRow {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: string;
  items_examined: number | null;
  items_changed: number | null;
  error: string | null;
}

export type Item = ProcessAutomation & { row: AutomationRow };

export type StatusFilter = 'all' | 'attention' | 'ok' | 'paused' | 'never';

const STATUS_OF: Record<AutomationHealth, Exclude<StatusFilter, 'all'>> = {
  failing: 'attention',
  ok: 'ok',
  running: 'ok',
  off: 'paused',
  never: 'never',
};

const STATUS_LABEL: Record<Exclude<StatusFilter, 'all'>, string> = {
  attention: 'Needs attention',
  ok: 'Working',
  paused: 'Paused',
  never: 'Never ran',
};

const RUN_LABEL: Record<string, string> = {
  success: 'Worked',
  partial: 'Partly worked',
  error: 'Failed',
  dry_run: 'Test run',
  running: 'Running',
};

async function fetchAutomations(): Promise<Item[]> {
  const { data, error } = await untypedFrom('admin_automations').select('*').order('name');
  if (error) throw error;
  return ((data ?? []) as unknown as AutomationRow[]).map((row) => ({
    slug: row.slug,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    schedule: row.schedule,
    last_run_at: row.last_run_at,
    last_run_status: row.last_run_status,
    consecutive_failures: row.consecutive_failures ?? 0,
    lifecycle_state: row.lifecycle_state,
    action_type: (row.action?.type as string | undefined) ?? null,
    trigger_type: (row.trigger?.type as string | undefined) ?? null,
    uses_job: !!row.action && 'job' in row.action,
    target: targetFromAction(row.action),
    row,
  }));
}

async function fetchRuns(slug: string): Promise<RunRow[]> {
  const { data, error } = await untypedFrom('admin_automation_runs')
    .select('id, started_at, finished_at, status, items_examined, items_changed, error')
    .eq('automation_slug', slug)
    .order('started_at', { ascending: false })
    .limit(15);
  if (error) throw error;
  return (data ?? []) as RunRow[];
}

/** Pure filter, exported for tests. */
export function filterItems(
  items: Item[],
  f: { q: string; status: StatusFilter; area: DomainId | 'all'; step: StageId | 'all' },
): Item[] {
  const q = f.q.trim().toLowerCase();
  return items.filter((a) => {
    if (f.status !== 'all' && STATUS_OF[automationHealth(a)] !== f.status) return false;
    if (f.area !== 'all' && classifyDomain(a) !== f.area) return false;
    if (f.step !== 'all' && classifyStage(a) !== f.step) return false;
    if (!q) return true;
    return [plainWhat(a), a.name, a.slug, a.target ?? '', a.description ?? '']
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}

const ORDER: Exclude<StatusFilter, 'all'>[] = ['attention', 'ok', 'never', 'paused'];

function StatusGlyph({ h }: { h: AutomationHealth }) {
  if (h === 'failing')
    return <XCircle size={16} className="shrink-0 text-destructive" aria-hidden="true" />;
  if (h === 'ok' || h === 'running')
    return <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />;
  if (h === 'off')
    return <Pause size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />;
  return <Clock size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function statusSentence(a: Item): string {
  const h = automationHealth(a);
  if (h === 'failing') {
    if (!a.enabled)
      return `Paused itself after ${a.consecutive_failures || a.row.auto_pause_threshold} failed runs in a row`;
    return a.consecutive_failures > 1
      ? `Failed ${a.consecutive_failures} times in a row`
      : 'Last run failed';
  }
  if (h === 'off') return 'Paused';
  if (h === 'never') return 'Has not run yet';
  if (h === 'running') return 'Running right now';
  return 'Working';
}

function whenLine(a: Item): string {
  const when = plainSchedule(a.schedule);
  const parts = [a.enabled ? (when ? `Runs ${when}` : 'Runs on demand') : 'Paused'];
  if (a.last_run_at)
    parts.push(
      `last ran ${formatDistanceToNowStrict(new Date(a.last_run_at), { addSuffix: true })}`,
    );
  return parts.join(' · ');
}

export default function AutomationList() {
  const qc = useQueryClient();
  const { isAdmin } = useAdminRoles();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);

  const q = params.get('q') ?? '';
  const status = (params.get('status') as StatusFilter | null) ?? 'all';
  const area = (params.get('area') as DomainId | null) ?? 'all';
  const step = (params.get('step') as StageId | null) ?? 'all';
  const openSlug = params.get('automation');

  const setParam = (key: string, value: string | null) =>
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        if (value && value !== 'all') next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: key !== 'automation' },
    );

  const listQ = useQuery({
    queryKey: ['admin-automations'],
    queryFn: fetchAutomations,
    refetchInterval: 60_000,
  });
  const items = useMemo(() => listQ.data ?? [], [listQ.data]);

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = {
      all: items.length,
      attention: 0,
      ok: 0,
      paused: 0,
      never: 0,
    };
    for (const a of items) c[STATUS_OF[automationHealth(a)]]++;
    return c;
  }, [items]);

  const shown = useMemo(
    () => filterItems(items, { q, status, area, step }),
    [items, q, status, area, step],
  );
  const groups = ORDER.map((g) => ({
    key: g,
    items: shown.filter((a) => STATUS_OF[automationHealth(a)] === g),
  })).filter((g) => g.items.length > 0);

  const open = items.find((a) => a.slug === openSlug) ?? null;
  const runsQ = useQuery({
    queryKey: ['admin-automation-runs', openSlug],
    queryFn: () => fetchRuns(openSlug as string),
    enabled: !!openSlug,
    refetchInterval: 30_000,
  });

  async function call(
    label: string,
    key: string,
    fn: () => PromiseLike<{ error: unknown; data?: unknown }>,
    ok: (d: unknown) => string,
  ) {
    setBusy(key);
    try {
      const { data, error } = await fn();
      if (error) throw error;
      toast.success(ok(data));
    } catch (err) {
      toast.error(`${label} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['admin-automations'] });
      void qc.invalidateQueries({ queryKey: ['admin-automation-runs'] });
      void qc.invalidateQueries({ queryKey: ['admin-process-map'] });
    }
  }

  const setEnabled = (a: Item, enabled: boolean) =>
    call(
      enabled ? 'Resume' : 'Pause',
      `toggle:${a.slug}`,
      () => supabase.rpc('admin_automation_set_enabled', { p_slug: a.slug, p_enabled: enabled }),
      () => (enabled ? `Resumed: ${plainWhat(a)}` : `Paused: ${plainWhat(a)}`),
    );
  const runNow = (a: Item) =>
    call(
      'Run',
      `run:${a.slug}`,
      () => supabase.rpc('admin_automation_run', { p_slug: a.slug }),
      () => `Started: ${plainWhat(a)}`,
    );
  const testRun = (a: Item) =>
    call(
      'Test run',
      `dry:${a.slug}`,
      () => supabase.rpc('admin_automation_dry_run', { p_slug: a.slug }),
      (d) => {
        const n = (d as { would_change?: number } | null)?.would_change ?? 0;
        return `Test run: would change ${n} item${n === 1 ? '' : 's'}. Nothing was changed.`;
      },
    );

  const pauseAll = (enabled: boolean) => {
    const verb = enabled ? 'Resume' : 'Pause';
    if (
      !window.confirm(`${verb} every automation? This affects everything that runs on a schedule.`)
    )
      return;
    void call(
      `${verb} all`,
      `all:${enabled}`,
      () => supabase.rpc('admin_automation_pause_all', { p_enabled: enabled }),
      (d) => {
        const n = (d as { changed?: number } | null)?.changed ?? 0;
        return `${verb}d ${n} automation${n === 1 ? '' : 's'}`;
      },
    );
  };
  const testAll = () =>
    call(
      'Test all',
      'dry-all',
      () => supabase.rpc('admin_automation_dry_run_all'),
      (d) => {
        const r = d as { automations_examined?: number; total_would_change?: number } | null;
        return `Test run of ${r?.automations_examined ?? 0} automations: would change ${r?.total_would_change ?? 0} items. Nothing was changed.`;
      },
    );

  useRegisterAdminCommandAction(
    isAdmin
      ? {
          id: 'automation.pause-all',
          label: 'Pause all automations',
          keywords: 'emergency kill switch stop',
          perform: () => pauseAll(false),
        }
      : null,
  );
  useRegisterAdminCommandAction(
    isAdmin
      ? {
          id: 'automation.resume-all',
          label: 'Resume all automations',
          keywords: 'enable restart',
          perform: () => pauseAll(true),
        }
      : null,
  );

  const stagesWithItems = STAGES.filter((s) => items.some((a) => classifyStage(a) === s.id));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="Search, e.g. “events”, “images”, “email”"
            aria-label="Search automations"
            className="pl-10"
          />
        </div>
        <Select value={area} onValueChange={(v) => setParam('area', v)}>
          <SelectTrigger className="w-48" aria-label="Area">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All areas</SelectItem>
            {DOMAINS.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={step} onValueChange={(v) => setParam('step', v)}>
          <SelectTrigger className="w-48" aria-label="Step in the process">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All steps</SelectItem>
            {stagesWithItems.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isAdmin && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={busy !== null}>
                Bulk actions
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void testAll()}>
                <FlaskConical size={14} aria-hidden="true" /> Test all (changes nothing)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => pauseAll(false)}>
                <Pause size={14} aria-hidden="true" /> Pause everything (emergency stop)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => pauseAll(true)}>
                <Play size={14} aria-hidden="true" /> Resume everything
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {(['all', ...ORDER] as StatusFilter[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => setParam('status', s)}
            className={`rounded-badge border px-2 py-0.5 text-xs2 ${
              status === s
                ? 'border-foreground bg-foreground text-background'
                : 'border-border-hairline'
            } ${s === 'attention' && counts.attention > 0 && status !== s ? 'font-bold text-destructive' : ''}`}
          >
            {s === 'all' ? 'All' : STATUS_LABEL[s]}{' '}
            <span className="tabular-nums">{counts[s]}</span>
          </button>
        ))}
      </div>

      {listQ.error && (
        <p role="alert" className="m-0 rounded-container bg-muted p-4 text-13">
          Could not load automations: {(listQ.error as Error).message}
        </p>
      )}
      {listQ.isLoading && (
        <div className="h-64 animate-pulse rounded-container bg-muted/40" aria-hidden="true" />
      )}
      {!listQ.isLoading && !listQ.error && shown.length === 0 && (
        <p className="m-0 text-13 text-muted-foreground">No automations match these filters.</p>
      )}

      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`grp-${g.key}`}>
          <h2
            id={`grp-${g.key}`}
            className={`m-0 mb-2 text-2xs uppercase tracking-wide ${g.key === 'attention' ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {STATUS_LABEL[g.key]} ({g.items.length})
          </h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {g.items.map((a) => {
              const h = automationHealth(a);
              const stage = STAGES.find((s) => s.id === classifyStage(a));
              const domain = DOMAINS.find((d) => d.id === classifyDomain(a));
              return (
                <li
                  key={a.slug}
                  className="relative flex items-center gap-4 rounded-element bg-card px-4 py-2.5 shadow-soft"
                >
                  <StatusGlyph h={h} />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`m-0 text-13 font-bold leading-snug ${h === 'off' ? 'text-muted-foreground' : ''}`}
                    >
                      {plainWhat(a)}
                    </p>
                    <p className="m-0 text-xs2 text-muted-foreground">
                      <span className="sr-only">{statusSentence(a)}. </span>
                      {whenLine(a)}
                      {domain && ` · ${domain.label}`}
                      {stage && ` · ${stage.label}`}
                    </p>
                    {h === 'failing' && (
                      <p className="m-0 text-xs2 font-bold text-destructive">{statusSentence(a)}</p>
                    )}
                  </div>
                  {/* Overlay sibling: the whole row opens the panel without nesting buttons. */}
                  <button
                    type="button"
                    onClick={() => setParam('automation', a.slug)}
                    aria-label={`Details: ${plainWhat(a)}`}
                    className="absolute inset-0 min-h-0 rounded-element"
                  />
                  {isAdmin && (
                    <div className="relative z-10 flex shrink-0 gap-2">
                      {a.enabled ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => void setEnabled(a, false)}
                        >
                          Pause
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => void setEnabled(a, true)}
                        >
                          Resume
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <Sheet open={!!open} onOpenChange={(o) => !o && setParam('automation', null)}>
        <SheetContent side="right" className="w-full overflow-auto p-6 sm:w-[520px]">
          {open && (
            <div className="flex flex-col gap-6">
              <SheetHeader>
                <SheetTitle className="text-title">{plainWhat(open)}</SheetTitle>
                <SheetDescription>{open.name}</SheetDescription>
              </SheetHeader>

              <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-13">
                <dt className="text-muted-foreground">Status</dt>
                <dd
                  className={`m-0 ${automationHealth(open) === 'failing' ? 'font-bold text-destructive' : ''}`}
                >
                  {statusSentence(open)}
                </dd>
                <dt className="text-muted-foreground">When</dt>
                <dd className="m-0">
                  {plainSchedule(open.schedule) ?? 'On demand'}
                  {open.enabled && open.schedule && ` · next run ${formatNextFire(open.schedule)}`}
                </dd>
                <dt className="text-muted-foreground">Area</dt>
                <dd className="m-0">{DOMAINS.find((d) => d.id === classifyDomain(open))?.label}</dd>
                <dt className="text-muted-foreground">Step</dt>
                <dd className="m-0">
                  <Link to={`/admin/automation?stage=${classifyStage(open)}`}>
                    {STAGES.find((s) => s.id === classifyStage(open))?.label} (show on map)
                  </Link>
                </dd>
                <dt className="text-muted-foreground">Safety</dt>
                <dd className="m-0">
                  Pauses itself after {open.row.auto_pause_threshold} failed runs in a row
                </dd>
              </dl>

              {usefulDescription(open) && <p className="m-0 text-13">{usefulDescription(open)}</p>}

              {isAdmin && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => void runNow(open)}
                    disabled={busy !== null || !open.enabled}
                    loading={busy === `run:${open.slug}`}
                  >
                    <Play size={14} aria-hidden="true" /> Run now
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => void testRun(open)}
                    disabled={busy !== null}
                    loading={busy === `dry:${open.slug}`}
                  >
                    <FlaskConical size={14} aria-hidden="true" /> Test run
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => void setEnabled(open, !open.enabled)}
                    disabled={busy !== null}
                  >
                    {open.enabled ? 'Pause' : 'Resume'}
                  </Button>
                </div>
              )}
              {isAdmin && (
                <p className="-mt-4 m-0 text-xs2 text-muted-foreground">
                  A test run shows what would change and changes nothing.
                </p>
              )}

              <section>
                <h3 className="m-0 mb-2 text-15 font-bold">Recent runs</h3>
                {runsQ.isLoading && <AdminTextSkeleton lines={2} />}
                {runsQ.data?.length === 0 && <AdminEmpty noun="runs" />}
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {runsQ.data?.map((r) => (
                    <li key={r.id} className="text-13">
                      <span
                        className={
                          r.status === 'error' ? 'font-bold text-destructive' : 'font-medium'
                        }
                      >
                        {RUN_LABEL[r.status] ?? r.status}
                      </span>{' '}
                      <span className="text-muted-foreground">
                        {formatDistanceToNowStrict(new Date(r.started_at), { addSuffix: true })}
                        {r.items_examined != null &&
                          ` · looked at ${r.items_examined}, changed ${r.items_changed ?? 0}`}
                      </span>
                      {r.error && (
                        <p className="m-0 mt-0.5 break-words text-xs2 text-destructive">
                          {r.error}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              <details className="text-13">
                <summary className="cursor-pointer select-none font-medium">
                  Technical details
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  <p className="m-0 font-mono text-2xs">
                    {open.slug}
                    {open.target && ` → ${open.target}`}
                    {open.schedule && ` · ${open.schedule}`}
                  </p>
                  {(['trigger', 'conditions', 'action'] as const).map((k) => (
                    <div key={k}>
                      <p className="m-0 mb-1 text-2xs uppercase tracking-wide text-muted-foreground">
                        {k}
                      </p>
                      <div className="overflow-auto rounded-element bg-muted p-2">
                        <StructuredValueView value={open.row[k] as never} className="text-xs" />
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
