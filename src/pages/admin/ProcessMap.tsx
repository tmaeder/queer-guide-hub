import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { formatDistanceToNowStrict } from 'date-fns';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { useIsMobile } from '@/hooks/use-mobile';
import { useProcessMap } from '@/hooks/useProcessMap';
import ProcessMapCanvas from '@/components/admin/process-map/ProcessMapCanvas';
import StageDetailPanel from '@/components/admin/process-map/StageDetailPanel';
import {
  DOMAINS,
  STAGES,
  automationHealth,
  classifyDomain,
  summarizeStages,
  type DomainId,
  type StageId,
  type StageSummary,
} from '@/components/admin/process-map/processMapModel';

const RECENT_MS = 15 * 60_000;

export default function ProcessMap({ embedded = false }: { embedded?: boolean } = {}) {
  const { data, isLoading, error, dataUpdatedAt } = useProcessMap();
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const domain = (params.get('domain') as DomainId | null) ?? null;
  const selected = (params.get('stage') as StageId | null) ?? null;

  useEffect(() => {
    if (!embedded) document.title = 'Process map · Admin · Queer Guide';
  }, [embedded]);

  const setParam = (key: string, value: string | null) =>
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const automations = useMemo(() => data?.automations ?? [], [data]);
  // Server time of the snapshot, so "live" is judged against when it was taken.
  const now = data ? Date.parse(data.generated_at) : 0;
  const summaries = useMemo(
    () => summarizeStages(automations, domain, now),
    [automations, domain, now],
  );

  // The schedule box stands for the whole (filtered) registry.
  const scheduleSummary = useMemo<StageSummary>(() => {
    const list = Object.values(summaries).flatMap((s) => s.automations);
    let lastRunAt: string | null = null;
    for (const a of list)
      if (a.enabled && a.last_run_at && (!lastRunAt || a.last_run_at > lastRunAt))
        lastRunAt = a.last_run_at;
    return {
      // Failing first, so the registry view opens on what needs attention.
      automations: [...list].sort(
        (x, y) =>
          Number(automationHealth(y) === 'failing') - Number(automationHealth(x) === 'failing'),
      ),
      active: list.filter((a) => a.enabled).length,
      failing: list.filter((a) => automationHealth(a) === 'failing').length,
      off: list.filter((a) => !a.enabled).length,
      lastRunAt,
      recentlyActive: !!lastRunAt && now - new Date(lastRunAt).getTime() < RECENT_MS,
    };
  }, [summaries, now]);

  const domainCounts = useMemo(() => {
    const c = new Map<DomainId, number>();
    for (const a of automations) c.set(classifyDomain(a), (c.get(classifyDomain(a)) ?? 0) + 1);
    return c;
  }, [automations]);

  const stage = STAGES.find((s) => s.id === selected) ?? null;
  const listHref = (id: StageId) => {
    const p = new URLSearchParams();
    if (id !== 'schedule') p.set('step', id);
    if (domain) p.set('area', domain);
    const qs = p.toString();
    return `/admin/automation/list${qs ? `?${qs}` : ''}`;
  };
  const stageSummary =
    selected === 'schedule' ? scheduleSummary : selected ? summaries[selected] : null;

  const chip = (id: DomainId | null, label: string, count: number) => (
    <button
      key={id ?? 'all'}
      type="button"
      onClick={() => setParam('domain', id)}
      aria-pressed={domain === id}
      className={`rounded-badge border px-2 py-0.5 text-xs2 ${
        domain === id ? 'border-foreground bg-foreground text-background' : 'border-border-hairline'
      }`}
    >
      {label} <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {!embedded && <AdminArchetypeHeader title="Process map" />}
      <p className="m-0 max-w-reading text-13 leading-relaxed text-muted-foreground">
        How content moves through Queer Guide: from a source, through checks and review, onto the
        site, and how background automations keep it up to date. Live data, refreshed every 30
        seconds.
        {dataUpdatedAt > 0 && (
          <> Updated {formatDistanceToNowStrict(new Date(dataUpdatedAt), { addSuffix: true })}.</>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by area">
        {chip(null, 'All areas', automations.length)}
        {DOMAINS.map((d) => chip(d.id, d.label, domainCounts.get(d.id) ?? 0))}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-container bg-muted p-8 text-center text-13 text-muted-foreground"
        >
          Could not load the process map: {(error as Error).message}
        </div>
      )}

      {isLoading && (
        <div className="h-[560px] animate-pulse rounded-container bg-muted/20" aria-hidden="true" />
      )}

      {data && !isMobile && (
        <div className="flex gap-4" style={{ height: 'calc(100vh - 260px)', minHeight: 600 }}>
          <div className="min-w-0 flex-1 overflow-hidden rounded-container bg-muted">
            <ProcessMapCanvas
              summaries={summaries}
              metrics={data.metrics}
              totals={scheduleSummary}
              selected={selected}
              onSelect={(id) => setParam('stage', id)}
            />
          </div>
          <aside className="w-96 shrink-0 overflow-y-auto rounded-container bg-muted p-4">
            <StageDetailPanel
              stage={stage}
              summary={stageSummary}
              metrics={data.metrics}
              listHref={stage ? listHref(stage.id) : undefined}
            />
          </aside>
        </div>
      )}

      {data && isMobile && (
        <div className="flex flex-col gap-2">
          {STAGES.map((s) => {
            const sum = s.id === 'schedule' ? scheduleSummary : summaries[s.id];
            const m = s.metric?.(data.metrics);
            const open = selected === s.id;
            return (
              <div key={s.id} className="rounded-container bg-muted p-4">
                <button
                  type="button"
                  onClick={() => setParam('stage', open ? null : s.id)}
                  aria-expanded={open}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <span className="text-13 font-bold">{s.label}</span>
                  <span className="text-2xs tabular-nums text-muted-foreground">
                    {m ? `${m.value} waiting · ` : ''}
                    {sum.failing > 0 ? `${sum.failing} failing` : `${sum.active} active`}
                  </span>
                </button>
                {open && (
                  <div className="mt-4">
                    <StageDetailPanel
                      stage={s}
                      summary={sum}
                      metrics={data.metrics}
                      listHref={listHref(s.id)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
