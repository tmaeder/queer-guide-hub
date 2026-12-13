import { Link } from 'react-router';
import { formatDistanceToNowStrict } from 'date-fns';
import { ArrowUpRight, CheckCircle2, Clock, XCircle } from '@/components/icons';
import { formatNextFire } from '@/lib/nextCronFire';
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
  return (
    <li>
      <Link
        to={`/admin/automation?automation=${encodeURIComponent(a.slug)}`}
        className="flex items-start gap-2 rounded-element px-2 py-1.5 no-underline hover:bg-background"
      >
        <HealthGlyph h={h} />
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-13 ${h === 'off' ? 'text-muted-foreground' : ''}`}>
            {a.name}
          </span>
          <span className="block text-2xs text-muted-foreground">
            <span className="sr-only">Status: </span>
            {HEALTH_LABEL[h]}
            {a.consecutive_failures > 0 && ` (${a.consecutive_failures}× in a row)`}
            {a.last_run_at &&
              ` · last ${formatDistanceToNowStrict(new Date(a.last_run_at), { addSuffix: true })}`}
            {a.enabled && a.schedule && ` · next ${formatNextFire(a.schedule)}`}
            {domain && ` · ${domain}`}
          </span>
        </span>
      </Link>
    </li>
  );
}

interface Props {
  stage: StageDef | null;
  summary: StageSummary | null;
  metrics: ProcessMetrics;
}

export default function StageDetailPanel({ stage, summary, metrics }: Props) {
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
        <h3 className="m-0 mb-1 text-2xs uppercase tracking-wide text-muted-foreground">
          Automations ({summary.automations.length})
        </h3>
        {summary.automations.length === 0 ? (
          <p className="m-0 text-13 text-muted-foreground">No automations in this step.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {summary.automations.map((a) => (
              <AutomationRow key={a.slug} a={a} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
