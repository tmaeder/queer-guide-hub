import { useEffect, useState } from 'react';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { JevReviewStatus } from './JevReviewStatus';
import { ReviewCleanupStatus } from './ReviewCleanupStatus';
import { KnowledgeReviewQueueLink } from './KnowledgeReviewQueue';
import {
  useReviewMachineActivity,
  useReviewRegionRecords,
  type RegionRecord,
  type ReviewPage,
} from '@/hooks/useAdminReview';
import { cmsEditPath } from '@/lib/cmsLinks';
import { reviewBlockerAction } from './reviewEvidence';

const fmt = (n: number | undefined | null) =>
  typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString() : '—';
const selectClass =
  'h-10 w-full min-w-0 rounded-element border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-sm';

/**
 * Everything machines do, kept off the decision list. Mobile first: one column of sections;
 * nothing here needs a person unless it says so.
 */
export function ReviewAutomationPanel({
  summary,
  onInspect,
}: {
  summary: Partial<ReviewPage> | undefined;
  onInspect: (scope: string, queue?: string) => void;
}) {
  const machine = useReviewMachineActivity();
  const [history, setHistory] = useState(false);
  const [page, setPage] = useState(1);
  const [resolved, setResolved] = useState<{
    total: number;
    rows: { id: string; label: string; decision: string; decided_at: string; item_id: string }[];
  } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await untypedSupabase
          .rpc('review_resolutions', { p_page: page })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        setResolved(data as typeof resolved);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [page, machine.dataUpdatedAt]);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <section aria-label="Overview" className="space-y-4 border-b border-border px-4 py-4 md:px-6">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {(
            [
              ['resolved', 'Automatically resolved · 24h', failed ? undefined : resolved?.total],
              ['research', 'Processing', summary?.research_total],
              ['human', 'Needs review', summary?.human_total],
              ['blocked', 'Blocked', summary?.blocked_total],
            ] as const
          ).map(([scope, label, value]) => (
            <button
              type="button"
              key={scope}
              className="rounded-container border border-border bg-card p-4 text-left hover:bg-muted"
              aria-expanded={scope === 'resolved' ? history : undefined}
              onClick={() => (scope === 'resolved' ? setHistory(!history) : onInspect(scope))}
            >
              <span className="block text-xs text-muted-foreground">{label}</span>
              <strong className="mt-1 block text-title tabular-nums">{fmt(value)}</strong>
            </button>
          ))}
        </div>
        {history && (
          <div className="space-y-2 text-sm">
            <p>Automated approvals and rejections in the last 24 hours.</p>
            {failed ? (
              <p role="alert">Decision history unavailable. Refresh to retry.</p>
            ) : !resolved ? (
              <p>Loading history…</p>
            ) : (
              <>
                {!resolved.rows.length && <p>No decisions on this page.</p>}
                <ul className="divide-y divide-border">
                  {resolved.rows.map((r) => (
                    <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span>
                        {r.label} · {r.decision === 'approve' ? 'Approved' : 'Rejected'}
                      </span>
                      <time dateTime={r.decided_at}>{new Date(r.decided_at).toLocaleString()}</time>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => {
                setResolved(null);
                setPage(page - 1);
              }}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!resolved || page * 30 >= resolved.total}
              onClick={() => {
                setResolved(null);
                setPage(page + 1);
              }}
            >
              Next
            </Button>
          </div>
        )}
      </section>
      <section aria-label="Category backlog" className="border-b border-border px-4 py-4 md:px-6">
        <h2 className="font-sans text-title font-bold">Category backlog</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Open a count to review cases. A case can appear in more than one category.
        </p>
        {machine.isError && (
          <div role="alert" className="mt-4 flex items-center justify-between gap-4 text-sm">
            <p>
              {machine.data
                ? 'Could not refresh counts. Showing last update.'
                : 'Category counts unavailable.'}
            </p>
            <Button size="sm" variant="outline" onClick={() => void machine.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {machine.data?.sourceHealth === undefined ? (
          !machine.isError && (
            <p
              className="mt-4 text-sm text-muted-foreground"
              role={machine.isLoading ? 'status' : undefined}
            >
              {machine.isLoading ? 'Loading category counts…' : 'Category counts unavailable.'}
            </p>
          )
        ) : machine.data.sourceHealth.length === 0 ? (
          <p className="mt-4 text-sm">No open categories.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <caption className="sr-only">Review cases by category and workflow status</caption>
              <thead className="border-b border-border text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 font-medium">
                    Category
                  </th>
                  {['Needs review', 'Ready', 'Researching', 'Blocked'].map((label) => (
                    <th key={label} scope="col" className="px-2 py-2 text-right font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {machine.data.sourceHealth.map((source) => (
                  <tr key={source.source_key} className="align-top">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 min-w-44 bg-background py-4 pr-4 text-left font-normal"
                    >
                      <span className="font-medium">{source.label}</span>
                      {!!source.blockers.length && (
                        <details className="mt-1 text-xs text-muted-foreground">
                          <summary className="cursor-pointer">What unblocks this category</summary>
                          <ul className="mt-2 max-w-sm space-y-2">
                            {source.blockers.map((blocker) => (
                              <li key={blocker.reason}>
                                {fmt(blocker.cases)}: {reviewBlockerAction(blocker.reason)}
                              </li>
                            ))}
                          </ul>
                          <p className="mt-2">
                            {fmt(source.overdue)} overdue · Oldest{' '}
                            {new Date(source.oldest_at).toLocaleDateString()}
                            {source.next_attempt_at &&
                              ` · Retry eligible ${new Date(source.next_attempt_at).toLocaleString()}`}
                          </p>
                        </details>
                      )}
                    </th>
                    {(
                      [
                        ['human', 'Needs review', source.needs_you],
                        ['ready', 'Ready', source.ready],
                        ['research', 'Researching', source.researching],
                        ['blocked', 'Blocked', source.blocked],
                      ] as const
                    ).map(([scope, label, count]) => (
                      <td key={scope} className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          disabled={count === 0}
                          aria-label={`${source.label}: ${label} ${fmt(count)}`}
                          className="min-h-10 min-w-10 rounded-element px-2 tabular-nums underline underline-offset-4 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground disabled:no-underline"
                          onClick={() => onInspect(scope, source.source_key)}
                        >
                          {fmt(count)}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-label="Machine actions" className="border-b border-border px-4 py-4 md:px-6">
        <h2 className="font-sans text-title font-bold">
          {fmt(machine.data?.decided24h)} machine actions in 24 hours
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Recorded approvals, duplicate merges, repairs, recovery attempts and resolved findings.
        </p>
        {machine.isError && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {machine.error.message}
          </p>
        )}
        {!!machine.data?.recent.length && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Recent activity
            </summary>
            <ul className="mt-4 divide-y divide-border border-y border-border">
              {machine.data.recent.slice(0, 20).map((row, index) => (
                <li key={`${row.at}-${index}`} className="py-2 text-sm">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span className="min-w-0 break-words font-medium">{row.source}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {row.outcome} · {new Date(row.at).toLocaleString()}
                    </span>
                  </p>
                  {row.note && (
                    <p className="mt-1 break-words text-xs text-muted-foreground">{row.note}</p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <RegionRecords />
      <ReviewCleanupStatus />
      <section aria-label="Automatic research" className="border-b border-border px-4 py-4 md:px-6">
        <h2 className="font-sans text-sm font-semibold">Automatic research</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {summary?.research_enabled === false
            ? 'Paused. '
            : 'Runs on a schedule and decides when evidence is clear. '}
          {fmt(summary?.research_total)} researching · {fmt(summary?.blocked_total)} blocked ·{' '}
          {fmt(summary?.ready_total)} ready
        </p>
        <JevReviewStatus />
      </section>
      <section aria-label="Inspect source rows" className="space-y-2 px-4 py-4 md:px-6">
        <h2 className="font-sans text-sm font-semibold">Inspect source rows</h2>
        <p className="text-sm text-muted-foreground">
          Raw tasks and detector findings, including those machines are handling.
        </p>
        <select
          aria-label="Source task scope"
          className={selectClass}
          value=""
          onChange={(event) => onInspect(event.target.value)}
        >
          <option value="" disabled>
            Choose a view
          </option>
          <option value="ready">Cases ready ({fmt(summary?.ready_total)})</option>
          <option value="research">Cases in research ({fmt(summary?.research_total)})</option>
          <option value="blocked">Blocked cases ({fmt(summary?.blocked_total)})</option>
          <option value="decisions">Raw decisions ({fmt(summary?.decisions_total)})</option>
          <option value="safety">High-risk source rows ({fmt(summary?.safety_total)})</option>
          <option value="overdue">Overdue source rows ({fmt(summary?.overdue_total)})</option>
          <option value="all">All source rows & findings ({fmt(summary?.all_total)})</option>
          <option value="public">Public-impact source rows</option>
        </select>
        <div className="flex flex-wrap gap-2 pt-2">
          <KnowledgeReviewQueueLink />
          <Button asChild variant="outline" size="sm" className="min-h-10">
            <Link to="/admin/diagnostics">Diagnostics</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}

const REGION_REASON: Record<RegionRecord['kind'], string> = {
  region: 'Region or county used as a city. Move its content to real towns.',
  non_city: 'Not a city but still linked. Move its links before archiving.',
};

/** Geography cases that wait on relinking content, not on research or a decision. */
function RegionRecords() {
  const records = useReviewRegionRecords();
  const rows = records.data ?? [];
  if (!records.isError && rows.length === 0) return null;
  return (
    <section aria-label="Region records" className="border-b border-border px-4 py-4 md:px-6">
      <h2 className="font-sans text-sm font-semibold">
        Region records: need relinking ({rows.length.toLocaleString()})
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        These geography cases stay open until their venues, events and birthplaces point at real
        towns. Machines leave them alone because the content often has no precise location.
      </p>
      {records.isError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {records.error.message}
        </p>
      )}
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {rows.map((r) => {
          const href = cmsEditPath('cities', r.city_id);
          const counts = [
            r.venues ? `${r.venues} venues` : null,
            r.events ? `${r.events} events` : null,
            r.people ? `${r.people} people` : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={r.case_id} className="py-2 text-sm">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                {href ? (
                  <Link to={href} className="min-w-0 break-words font-medium">
                    {r.name}
                  </Link>
                ) : (
                  <span className="min-w-0 break-words font-medium">{r.name}</span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {[r.country_code, counts].filter(Boolean).join(' · ')}
                </span>
              </p>
              <p className="mt-1 break-words text-xs text-muted-foreground">
                {REGION_REASON[r.kind]}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
