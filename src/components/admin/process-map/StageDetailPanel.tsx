import { Link } from 'react-router';
import { formatDistanceToNowStrict } from 'date-fns';
import { ArrowUpRight, CheckCircle2, Clock, XCircle } from '@/components/icons';
import { plainSchedule, plainWhat, usefulDescription } from './describeAutomation';
import {
  automationHealth,
  DOMAINS,
  classifyDomain,
  type AutomationHealth,
  type ProcessAutomation,
  type ProcessMetrics,
  type StageDef,
  type StageSummary,
} from './processMapModel';

const nf = new Intl.NumberFormat('en-US');

const HEALTH_LABEL: Record<AutomationHealth, string> = {
  failing: 'Failing',
  off: 'Off',
  running: 'Running',
  ok: 'OK',
  never: 'Never ran',
};

function HealthGlyph({ h }: { h: AutomationHealth }) {
  if (h === 'failing')
    return <XCircle size={14} className="shrink-0 text-destructive" aria-hidden="true" />;
  if (h === 'ok') return <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />;
  return <Clock size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function AutomationRow({ a }: { a: ProcessAutomation }) {
  const h = automationHealth(a);
  const domain = DOMAINS.find((d) => d.id === classifyDomain(a))?.label;
  const when = plainSchedule(a.schedule);
  const desc = usefulDescription(a);
  return (
    <li className="rounded-element bg-card px-4 py-2.5">
      <div className="flex items-start gap-2">
        <span className="pt-0.5">
          <HealthGlyph h={h} />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className={`m-0 text-13 font-bold leading-snug ${h === 'off' ? 'text-muted-foreground' : ''}`}
          >
            {plainWhat(a)}
          </p>
          <p className="m-0 mt-0.5 text-xs2 text-muted-foreground">
            <span className="sr-only">Status: {HEALTH_LABEL[h]}. </span>
            {h === 'off' ? 'Switched off' : when ? `Runs ${when}` : 'Runs on demand'}
            {a.last_run_at &&
              ` · last run ${formatDistanceToNowStrict(new Date(a.last_run_at), { addSuffix: true })}`}
            {domain && ` · ${domain}`}
          </p>
          {h === 'failing' && (
            <p className="m-0 mt-0.5 text-xs2 font-bold text-destructive">
              Last run failed
              {a.consecutive_failures > 1 && ` (${a.consecutive_failures}× in a row)`}
            </p>
          )}
          <details className="m-0 mt-1 text-xs2 text-muted-foreground">
            <summary className="cursor-pointer select-none">Details</summary>
            <div className="mt-1 flex flex-col gap-1">
              <span>
                <span className="font-medium text-foreground">{a.name}</span>
              </span>
              {desc && <span>{desc}</span>}
              <span className="font-mono text-2xs">
                {a.slug}
                {a.target && ` → ${a.target}`}
                {a.schedule && ` · ${a.schedule}`}
              </span>
              <Link
                to={`/admin/automation/list?automation=${encodeURIComponent(a.slug)}`}
                className="inline-flex items-center gap-1 font-medium text-foreground"
              >
                Open in Automations
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            </div>
          </details>
        </div>
      </div>
    </li>
  );
}

const GROUPS: { label: string; match: (h: AutomationHealth) => boolean }[] = [
  { label: 'Needs attention', match: (h) => h === 'failing' },
  { label: 'Running', match: (h) => h === 'ok' || h === 'running' || h === 'never' },
  { label: 'Switched off', match: (h) => h === 'off' },
];

function AutomationList({ list }: { list: ProcessAutomation[] }) {
  return (
    <div className="flex flex-col gap-4">
      {GROUPS.map((g) => {
        const items = list.filter((a) => g.match(automationHealth(a)));
        if (!items.length) return null;
        return (
          <section key={g.label}>
            <h3
              className={`m-0 mb-2 text-2xs uppercase tracking-wide ${
                g.label === 'Needs attention' ? 'text-destructive' : 'text-muted-foreground'
              }`}
            >
              {g.label} ({items.length})
            </h3>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {items.map((a) => (
                <AutomationRow key={a.slug} a={a} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

interface Props {
  stage: StageDef | null;
  summary: StageSummary | null;
  metrics: ProcessMetrics;
  /** Opens this step's automations in the full list, with filters applied. */
  listHref?: string;
}

export default function StageDetailPanel({ stage, summary, metrics, listHref }: Props) {
  if (!stage || !summary) {
    return (
      <div className="flex flex-col gap-2 text-13 text-muted-foreground">
        <p className="m-0 font-medium text-foreground">How to read this map</p>
        <p className="m-0">
          A record travels left to right: fetched from a source, cleaned, checked, enriched,
          reviewed and committed. Once live, background engines keep it searchable, correct and
          complete.
        </p>
        <p className="m-0">
          Numbers on a box are records waiting at that step right now. A moving line means work is
          flowing. A red box has an automation that is failing.
        </p>
        <p className="m-0">Click a box to see how it works and which automations run it.</p>
      </div>
    );
  }
  const Icon = stage.icon;
  const metric = stage.metric?.(metrics) ?? null;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="m-0 flex items-center gap-2 text-title font-bold">
          <Icon size={18} aria-hidden="true" />
          {stage.label}
        </h2>
        <p className="m-0 mt-2 text-13 leading-relaxed">{stage.explain}</p>
      </div>

      {metric && (
        <p className="m-0 text-13">
          <span className="text-title font-bold tabular-nums">{nf.format(metric.value)}</span>{' '}
          <span className="text-muted-foreground">{metric.label}</span>
        </p>
      )}

      {stage.link && (
        <Link to={stage.link.to} className="inline-flex items-center gap-1 text-13 font-medium">
          {stage.link.label}
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      )}

      <div>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-15 font-bold">What runs here ({summary.automations.length})</h3>
          {listHref && summary.automations.length > 0 && (
            <Link to={listHref} className="text-13 font-medium">
              Open in list
            </Link>
          )}
        </div>
        {summary.automations.length === 0 ? (
          <p className="m-0 text-13 text-muted-foreground">
            No automation of its own. This step is driven by the steps around it.
          </p>
        ) : (
          <AutomationList list={summary.automations} />
        )}
      </div>
    </div>
  );
}
