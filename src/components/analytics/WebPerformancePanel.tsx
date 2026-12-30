import { useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface FieldRow {
  metric: string;
  route: string;
  device: string;
  build: string;
  samples: number;
  p75: number | null;
}
interface Summary {
  days: number;
  sampledEvents: number;
  atLimit: boolean;
  rows: FieldRow[];
}

// Upper bounds for good and needs improvement, in milliseconds except CLS.
const thresholds: Record<string, [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  TTFB: [800, 1800],
};

function rating({ metric, p75 }: FieldRow) {
  if (metric === 'Image failures') return 'Failed images';
  const limits = thresholds[metric];
  if (!limits || p75 == null) return 'Unrated';
  if (p75 <= limits[0]) return 'Good';
  return p75 <= limits[1] ? 'Needs improvement' : 'Poor';
}

function Measurements({ data }: { data: Summary }) {
  const [search, setSearch] = useState('');
  const [device, setDevice] = useState('all');
  const [metric, setMetric] = useState('all');
  const [status, setStatus] = useState('All groups');
  const term = search.trim().toLowerCase();
  const matches = data.rows.filter(
    (row) =>
      (device === 'all' || row.device === device) &&
      (metric === 'all' || row.metric === metric) &&
      (row.route.toLowerCase().includes(term) || row.build.toLowerCase().includes(term)),
  );
  const rows = matches.filter((row) => status === 'All groups' || rating(row) === status);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {data.sampledEvents.toLocaleString()} recorded events. Up to 100 groups with the most
        samples, split by page, device, metric and build.{' '}
        {data.atLimit && 'Event sample limit reached.'}
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          type="search"
          aria-label="Page or build"
          placeholder="Find page or build"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="lg:col-span-2"
        />
        {(['device', 'metric'] as const).map((key) => (
          <Select
            key={key}
            value={key === 'device' ? device : metric}
            onValueChange={key === 'device' ? setDevice : setMetric}
          >
            <SelectTrigger aria-label={key === 'device' ? 'Device' : 'Metric'}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All {key}s</SelectItem>
              {[...new Set(data.rows.map((row) => row[key]))].sort().map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Performance rating">
        {['All groups', 'Poor', 'Needs improvement', 'Good', 'Failed images', 'Unrated'].map(
          (label) => {
            const count =
              label === 'All groups'
                ? matches.length
                : matches.filter((row) => rating(row) === label).length;
            return (
              <Button
                key={label}
                size="sm"
                variant={status === label ? 'default' : 'outline'}
                aria-pressed={status === label}
                onClick={() => setStatus(label)}
              >
                {label} · {count}
              </Button>
            );
          },
        )}
      </div>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">How to read p75 and ratings</summary>
        <p className="mt-2">
          75% of samples fall at or below p75. Small samples can vary widely. Good targets are LCP
          (main content) ≤ 2,500 ms, INP (interaction) ≤ 200 ms, CLS (layout shift) ≤ 0.1 and TTFB
          (first byte) ≤ 800 ms. Image load times have no rating. Failed images are counts only.
        </p>
      </details>
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <span role="status" className="text-sm">
          {rows.length
            ? `Showing ${rows.length} of ${data.rows.length} groups`
            : 'No matching groups.'}
        </span>
        {(search || device !== 'all' || metric !== 'all' || status !== 'All groups') && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch('');
              setDevice('all');
              setMetric('all');
              setStatus('All groups');
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {rows.length > 0 && (
        <Table variant="admin" stackOnMobile>
          <TableHeader>
            <TableRow>
              {['Page', 'Device', 'Metric', 'p75', 'Rating', 'Samples', 'Build'].map((label) => (
                <TableHead key={label}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.route}-${row.device}-${row.metric}-${row.build}`}>
                <TableCell className="break-all">{row.route}</TableCell>
                <TableCell>{row.device}</TableCell>
                <TableCell>{row.metric}</TableCell>
                <TableCell className="tabular-nums whitespace-nowrap">
                  {row.p75 == null
                    ? '—'
                    : row.metric === 'CLS'
                      ? row.p75.toFixed(3)
                      : `${Math.round(row.p75).toLocaleString()} ms`}
                </TableCell>
                <TableCell
                  className={
                    ['Poor', 'Failed images'].includes(rating(row))
                      ? 'text-destructive font-medium'
                      : undefined
                  }
                >
                  {rating(row)}
                </TableCell>
                <TableCell className="tabular-nums">{row.samples.toLocaleString()}</TableCell>
                <TableCell title={row.build}>{row.build.slice(0, 7)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export function WebPerformancePanel() {
  const { user } = useAuth();
  const [currentOnly, setCurrentOnly] = useState(false);
  const query = useQuery({
    queryKey: ['admin-web-performance', user?.id, currentOnly],
    enabled: Boolean(user),
    retry: false,
    staleTime: currentOnly ? 0 : 60_000,
    queryFn: async (): Promise<Summary & { build?: string }> => {
      let build: string | undefined;
      if (currentOnly) {
        // An admin tab can stay open across deployments.
        const response = await fetch(`/build-id.txt?speed=${Date.now()}`, { cache: 'no-store' });
        build = (await response.text()).trim();
        if (!response.ok || !/^[0-9a-f]{40}$/.test(build)) throw new Error('Invalid build ID');
      }
      const { data, error } = await supabase.functions.invoke('umami-dashboard', {
        body: { action: 'get_performance_stats', ...(build ? { build } : {}) },
      });
      if (error) throw error;
      if (!data || !Array.isArray(data.rows)) throw new Error('Invalid performance summary');
      if (build && data.rows.some((row: FieldRow) => row.build !== build)) {
        throw new Error('Unexpected build in performance summary');
      }
      return { ...data, build };
    },
  });
  return (
    <section aria-labelledby="field-performance-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex-1 min-w-48">
          <h2 id="field-performance-title" className="text-title font-bold">
            Visitor performance
          </h2>
          <p className="text-sm text-muted-foreground">
            Last seven days of consented visitor samples. Automated tests excluded. Image timings
            capped at ten and failures at five per page.
          </p>
        </div>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {query.isFetching ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Build">
        {[false, true].map((current) => (
          <Button
            key={String(current)}
            size="sm"
            variant={currentOnly === current ? 'default' : 'outline'}
            aria-pressed={currentOnly === current}
            onClick={() => setCurrentOnly(current)}
          >
            {current ? 'Current build' : 'All builds'}
          </Button>
        ))}
        {query.data?.build && !query.isError && (
          <code className="text-sm" title={query.data.build}>
            {query.data.build.slice(0, 7)}
          </code>
        )}
      </div>
      {query.isPending ? (
        <p role="status">Loading field measurements…</p>
      ) : query.isError ? (
        <p role="alert">Unable to load field measurements. Try Refresh.</p>
      ) : query.data.rows.length === 0 ? (
        <p role="status">
          {currentOnly
            ? 'No consented visitor samples for this build yet. Refresh after visitors use the site.'
            : 'Waiting for consented visitor samples.'}
        </p>
      ) : (
        <Measurements key={user?.id} data={query.data} />
      )}
    </section>
  );
}
