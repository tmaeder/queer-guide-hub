import { useMemo } from 'react';
import { TravelMeetFunnel } from './TravelMeetFunnel';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Legend,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from 'recharts';
import { ArrowRight } from '@/components/icons';
import { useWebsiteStats } from './useWebsiteStats';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { monoChartAxis, monoChartGrid, monoChartStroke } from '@/lib/chartPalette';
import { callSearchIntelligence, type AnalyticsSummary } from '@/hooks/useSearchIntelligence';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';

interface FunnelSummary {
  window_days: number;
  saves: number;
  trip_adds: number;
  savers: number;
  planners: number;
  clickers: number;
  booking_clicks: number;
  impressions: number;
  save_to_trip_pct: number | null;
  trip_to_booking_pct: number | null;
  affiliate_ctr_pct: number | null;
}

interface TrendRow {
  bucket: string;
  clicks: number;
  impressions: number;
  ctr: number | null;
}

interface CohortRow {
  cohort_week: string;
  week_offset: number;
  users: number;
  retained: number;
}

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

export function GrowthConversionDashboard() {
  const [params, setParams] = useSearchParams();
  const days = PERIODS.find((period) => period.value === params.get('days'))?.value ?? '30';
  function setDays(value: string) {
    const next = new URLSearchParams(params);
    next.set('days', value);
    setParams(next);
  }

  const funnel = useQuery({
    queryKey: ['growth-funnel', days],
    queryFn: async (): Promise<FunnelSummary> => {
      const { data, error } = await untypedSupabase.rpc('growth_funnel_summary', {
        p_days: Number(days),
      });
      if (error || !data) throw error ?? new Error('Missing analytics data');
      return data as FunnelSummary;
    },
  });

  const trend = useQuery({
    queryKey: ['affiliate-trend', days],
    queryFn: async (): Promise<TrendRow[]> => {
      const { data, error } = await untypedSupabase.rpc('affiliate_revenue_trend', {
        p_days: Number(days),
        p_bucket: 'day',
      });
      if (error || !data) throw error ?? new Error('Missing analytics data');
      return (data ?? []) as TrendRow[];
    },
  });

  const views = useWebsiteStats(`${days}d`);

  const search = useQuery({
    queryKey: ['growth-search', days],
    queryFn: async (): Promise<AnalyticsSummary | null> => {
      const res = await callSearchIntelligence<AnalyticsSummary>('analytics/summary', {
        searchParams: { since: `${days}d` },
      });
      if (!res.success) throw new Error(res.error);
      return res.data;
    },
  });

  // Weekly retention cohorts — independent of the day window (cohorts are weekly).
  const cohorts = useQuery({
    queryKey: ['growth-cohorts'],
    queryFn: async (): Promise<CohortRow[]> => {
      const { data, error } = await untypedSupabase.rpc('engagement_cohort_retention', {
        p_weeks: 8,
      });
      if (error || !data) throw error ?? new Error('Missing analytics data');
      return (data ?? []) as CohortRow[];
    },
  });

  const cohortGrid = useMemo(() => buildCohortGrid(cohorts.data ?? []), [cohorts.data]);

  const f = funnel.data;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-13 text-muted-foreground">
          Recorded activity during selected period. Account totals exclude test accounts.
        </p>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger aria-label="Growth period" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="text-15 font-semibold">Website and account activity</h2>
        {funnel.isError && <p role="alert">Account activity unavailable.</p>}
        {views.isError && <p role="alert">Website traffic unavailable.</p>}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Stat
            label="Page views"
            value={views.data?.totalPageViews.toLocaleString() ?? '—'}
            sub="Consented views outside admin"
          />
          <Stat
            label="Saves"
            value={f?.saves.toLocaleString() ?? '—'}
            sub="Favorites still saved"
          />
          <Stat label="Trips created" value={f?.trip_adds.toLocaleString() ?? '—'} />
          <Stat label="Affiliate clicks" value={f?.booking_clicks.toLocaleString() ?? '—'} />
        </div>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-15 font-semibold">Save to affiliate click</h2>
        {funnel.isLoading ? (
          <AdminTextSkeleton lines={3} />
        ) : (
          f &&
          (f.savers === 0 ? (
            <p className="text-13 text-muted-foreground">
              No accounts saved items in this period. Conversion rates unavailable.
            </p>
          ) : (
            <div className="rounded-element bg-card shadow-soft p-4 md:p-6">
              <p className="text-13">
                <strong className="text-headline tabular-nums mr-2">
                  {pct(Number(((100 * f.clickers) / f.savers).toFixed(1)))}
                </strong>
                {f.clickers.toLocaleString()} of {f.savers.toLocaleString()} savers created a trip
                and clicked an affiliate link
              </p>
              <ol className="my-6 space-y-6">
                {[
                  {
                    label: 'Saved an item',
                    count: f.savers,
                    detail: 'Starting accounts',
                    rate: null,
                    previous: null,
                  },
                  {
                    label: 'Created a trip',
                    count: f.planners,
                    detail: `${f.planners.toLocaleString()} of ${f.savers.toLocaleString()} savers`,
                    rate: f.save_to_trip_pct,
                    previous: f.savers,
                  },
                  {
                    label: 'Clicked an affiliate link',
                    count: f.clickers,
                    detail: f.planners
                      ? `${f.clickers.toLocaleString()} of ${f.planners.toLocaleString()} planners`
                      : 'No planners to convert',
                    rate: f.trip_to_booking_pct,
                    previous: f.planners,
                  },
                ].map((stage) => (
                  <li key={stage.label}>
                    <div className="flex justify-between gap-2 text-sm font-medium">
                      <span>{stage.label}</span>
                      <span className="tabular-nums">{stage.count.toLocaleString()}</span>
                    </div>
                    <div aria-hidden className="my-2 h-2 rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-foreground"
                        style={{ width: `${(100 * stage.count) / f.savers}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
                      <span>{stage.detail}</span>
                      {stage.previous !== null && stage.previous > 0 && (
                        <span className="tabular-nums">
                          <strong className="text-foreground">{pct(stage.rate)}</strong> advanced ·{' '}
                          {(stage.previous - stage.count).toLocaleString()} dropped off
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted-foreground">
                Bars show the share of original savers. Each account must complete steps in order
                within selected period. Affiliate clicks do not confirm bookings.
              </p>
            </div>
          ))
        )}
      </section>

      <TravelMeetFunnel days={days} />

      {/* Affiliate clicks / CTR trend */}
      <section className="flex flex-col gap-4">
        <h2 className="text-15 font-semibold">Affiliate clicks &amp; CTR over time</h2>
        {f && (
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Recorded impressions" value={f.impressions.toLocaleString()} />
            <Stat
              label="Affiliate CTR"
              value={pct(f.affiliate_ctr_pct)}
              sub={f.impressions ? undefined : 'No impressions recorded'}
            />
          </div>
        )}
        {trend.isError ? (
          <p role="alert">Affiliate trend unavailable.</p>
        ) : trend.isLoading ? (
          <AdminTextSkeleton lines={3} />
        ) : (trend.data?.length ?? 0) === 0 ? (
          <p className="text-13 text-muted-foreground">
            No affiliate clicks or impressions recorded in this period.
          </p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend.data} margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
                <CartesianGrid {...monoChartGrid} />
                <XAxis dataKey="bucket" {...monoChartAxis} />
                <YAxis yAxisId="left" {...monoChartAxis} />
                <YAxis yAxisId="right" orientation="right" unit="%" {...monoChartAxis} />
                <Tooltip />
                <Legend />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="clicks"
                  stroke="hsl(var(--foreground))"
                  strokeWidth={2}
                  dot={trend.data?.length === 1}
                  name="Clicks"
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="ctr"
                  stroke="hsl(var(--foreground) / 0.5)"
                  strokeWidth={2}
                  strokeDasharray={monoChartStroke(1)}
                  dot={trend.data?.length === 1}
                  name="CTR %"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Engagement retention cohorts */}
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-15 font-semibold">Weekly retention cohorts</h2>
          <p className="text-13 text-muted-foreground">
            Accounts with recorded activity in subsequent weeks. Last eight UTC weeks including
            current partial week. Blank cells indicate future weeks.
          </p>
        </div>
        {cohorts.isError ? (
          <p role="alert">Retention unavailable.</p>
        ) : cohorts.isLoading ? (
          <AdminTextSkeleton lines={3} />
        ) : cohortGrid.rows.length === 0 ? (
          <p className="text-13 text-muted-foreground">Not enough activity history yet.</p>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-13">
              <thead>
                <tr>
                  <th className="p-2 text-left font-medium text-muted-foreground">Cohort week</th>
                  <th className="p-2 text-right font-medium text-muted-foreground">Users</th>
                  {cohortGrid.offsets.map((o) => (
                    <th
                      key={o}
                      className="p-2 text-center font-medium text-muted-foreground tabular-nums"
                    >
                      W{o}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohortGrid.rows.map((r) => (
                  <tr key={r.cohortWeek}>
                    <td className="p-2 whitespace-nowrap tabular-nums">{r.cohortWeek}</td>
                    <td className="p-2 text-right tabular-nums text-muted-foreground">{r.users}</td>
                    {cohortGrid.offsets.map((o) => {
                      const cell = r.cells[o];
                      if (cell == null) return <td key={o} className="p-2" />;
                      return (
                        <td key={o} className="p-1 text-center">
                          <span
                            className="inline-block min-w-[3rem] rounded-badge px-2 py-1 tabular-nums"
                            style={{
                              backgroundColor: `hsl(var(--foreground) / ${(0.08 + 0.8 * cell).toFixed(3)})`,
                              color:
                                cell > 0.5 ? 'hsl(var(--background))' : 'hsl(var(--foreground))',
                            }}
                          >
                            {Math.round(cell * 100)}%
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Search conversion KPI → links to existing dashboard */}
      <section className="flex flex-col gap-4">
        <h2 className="text-15 font-semibold">Search conversion</h2>
        {search.isError && <p role="alert">Search analytics unavailable.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Stat label="Search CTR" value={pct(search.data?.total ? search.data.ctr_pct : null)} />
          <Stat
            label="Zero-result rate"
            value={pct(search.data?.total ? search.data.zero_pct : null)}
            tone={(search.data?.zero_pct ?? 0) > 5 ? 'warn' : undefined}
          />
          <Stat
            label="Recorded searches"
            value={search.data ? search.data.total.toLocaleString() : '—'}
            sub={search.data ? `${search.data.distinct_q} distinct` : undefined}
          />
        </div>
        <Link
          to="/admin/search-intelligence?tab=analytics"
          className="inline-flex items-center gap-1 text-13 font-medium no-underline hover:underline"
        >
          View search intelligence <ArrowRight size={14} />
        </Link>
      </section>
    </div>
  );
}

interface CohortGridRow {
  cohortWeek: string;
  users: number;
  cells: Record<number, number>; // week_offset -> retention fraction 0..1
}

/** Pivot flat cohort rows into a matrix: cohort week × week-offset retention fraction. */
function buildCohortGrid(rows: CohortRow[]): { offsets: number[]; rows: CohortGridRow[] } {
  const byWeek = new Map<string, CohortGridRow>();
  const offsetSet = new Set<number>();
  for (const r of rows) {
    offsetSet.add(r.week_offset);
    let row = byWeek.get(r.cohort_week);
    if (!row) {
      row = { cohortWeek: r.cohort_week, users: r.users, cells: {} };
      byWeek.set(r.cohort_week, row);
    }
    row.users = Math.max(row.users, r.users);
    row.cells[r.week_offset] = r.users > 0 ? r.retained / r.users : 0;
  }
  const offsets = [...offsetSet].sort((a, b) => a - b);
  const grid = [...byWeek.values()].sort((a, b) => (a.cohortWeek < b.cohortWeek ? 1 : -1));
  return { offsets, rows: grid };
}

function pct(v: number | null): string {
  return v == null ? '—' : `${v}%`;
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'warn';
}) {
  return (
    <div className="rounded-element p-4 bg-surface-container">
      <p className="text-2xs uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-headline font-bold tabular-nums ${tone === 'warn' ? 'text-destructive' : ''}`}
      >
        {value}
      </p>
      {sub && <p className="mt-1 text-2xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
