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

export function WebPerformancePanel() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['admin-web-performance', user?.id],
    enabled: Boolean(user),
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<Summary> => {
      const { data, error } = await supabase.functions.invoke('umami-dashboard', {
        body: { action: 'get_performance_stats' },
      });
      if (error) throw error;
      if (!data || !Array.isArray(data.rows)) throw new Error('Invalid performance summary');
      return data;
    },
  });
  return (
    <section aria-labelledby="field-performance-title" className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="field-performance-title" className="font-display text-title">
            Visitor performance
          </h2>
          <p className="text-sm text-muted-foreground">
            Last seven days of consented visitor samples. Automated tests excluded. Image timings
            capped at ten and failures at five per page.
          </p>
        </div>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </Button>
      </div>
      {query.isPending ? (
        <p role="status">Loading field measurements…</p>
      ) : query.isError ? (
        <p role="alert">Unable to load field measurements. Try Refresh.</p>
      ) : query.data.rows.length === 0 ? (
        <p role="status">Waiting for consented visitor samples.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {query.data.sampledEvents.toLocaleString()} recorded events. p75 means 75% of samples
            finish at or below this value. {query.data.atLimit && 'Event sample limit reached.'}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                {['Page', 'Device', 'Metric', 'p75', 'Samples', 'Build'].map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.rows.map((row) => (
                <TableRow key={`${row.route}-${row.device}-${row.metric}-${row.build}`}>
                  <TableCell>{row.route}</TableCell>
                  <TableCell>{row.device}</TableCell>
                  <TableCell>{row.metric}</TableCell>
                  <TableCell>
                    {row.p75 == null
                      ? '—'
                      : row.metric === 'CLS'
                        ? row.p75.toFixed(3)
                        : `${Math.round(row.p75).toLocaleString()} ms`}
                  </TableCell>
                  <TableCell>{row.samples.toLocaleString()}</TableCell>
                  <TableCell title={row.build}>{row.build.slice(0, 7)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </section>
  );
}
