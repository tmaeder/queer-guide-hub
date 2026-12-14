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
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <section aria-label="Category backlog" className="border-b border-border px-4 py-4 md:px-6">
        <h2 className="font-sans text-title font-bold">Category backlog</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Open a count to work that category. Blocked cases need new evidence or a decision;
          unchanged blockers stop retrying. A case can belong to several categories.
        </p>
        {machine.isError && <p role="alert">Category counts unavailable. Refresh to retry.</p>}
        {machine.data?.sourceHealth === undefined ? (
          <p className="mt-4 text-sm text-muted-foreground">Category counts unavailable.</p>
        ) : machine.data.sourceHealth.length === 0 ? (
          <p className="mt-4 text-sm">No open categories.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border border-y border-border">
            {machine.data.sourceHealth.map((source) => (
              <li key={source.source_key} className="py-4">
                <h3 className="text-sm font-semibold">{source.label}</h3>
                <div className="mt-1 flex flex-wrap gap-x-4">
                  {(
                    [
                      ['human', 'Needs you', source.needs_you],
                      ['ready', 'Ready', source.ready],
                      ['research', 'Researching', source.researching],
                      ['blocked', 'Blocked', source.blocked],
                    ] as const
                  ).map(([scope, label, count]) => (
                    <button
                      key={scope}
                      type="button"
                      disabled={count === 0}
                      aria-label={`${source.label}: ${label} ${fmt(count)}`}
                      className="min-h-10 text-sm tabular-nums underline underline-offset-4 disabled:text-muted-foreground disabled:no-underline"
                      onClick={() => onInspect(scope, source.source_key)}
                    >
                      {label} {fmt(count)}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {fmt(source.overdue)} overdue · Oldest{' '}
                  {new Date(source.oldest_at).toLocaleDateString()}
                  {source.next_attempt_at &&
                    ` · Retry eligible ${new Date(source.next_attempt_at).toLocaleString()}`}
                </p>
                {!!source.blockers.length && (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer">What unblocks this category</summary>
                    <ul className="mt-2 space-y-1 text-muted-foreground">
                      {source.blockers.map((blocker) => (
                        <li key={blocker.reason}>
                          {fmt(blocker.cases)}: {reviewBlockerAction(blocker.reason)}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Machine decisions" className="border-b border-border px-4 py-4 md:px-6">
        <h2 className="font-sans text-title font-bold">
          {fmt(machine.data?.decided24h)} machine decisions in 24 hours
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Closed without a person: auto-approvals, duplicate merges, repairs and resolved findings.
        </p>
        {machine.isError && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {machine.error.message}
          </p>
        )}
        {!!machine.data?.recent.length && (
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
