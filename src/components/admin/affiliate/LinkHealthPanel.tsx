/**
 * Link Health tab — global link_health rollup across marketplace listings,
 * per-merchant breakdown (admin_merchant_overview), and the most recently
 * broken listings. Data is written by the daily marketplace-link-checker cron.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ExternalLink } from '@/components/icons';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Stat } from './Stat';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { useMerchantOverview } from './useMerchantOverview';

interface BrokenListing {
  id: string;
  title: string;
  merchant_domain: string | null;
  link_health: string;
  link_checked_at: string | null;
  external_url: string | null;
  affiliate_url: string | null;
  status: string | null;
}

const HEALTH_STATES = ['ok', 'redirect', 'broken', 'timeout', 'unchecked'] as const;

export function LinkHealthPanel({ days }: { days: string }) {
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);

  // A failed or timed-out count used to read as `count ?? 0`, so the cards
  // printed 0 broken while the table below listed broken rows. A count we did
  // not get is now an error, and the cards say "unavailable" instead of zero.
  const {
    data: rollup,
    isLoading: rollupLoading,
    error: rollupError,
  } = useQuery({
    queryKey: ['link-health-rollup'],
    queryFn: async () => {
      const counts: Record<string, number> = {};
      await Promise.all(
        HEALTH_STATES.map(async (state) => {
          const { count, error } = await untypedSupabase
            .from('marketplace_listings')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'active')
            .eq('link_health', state);
          if (error) throw error;
          if (count == null) throw new Error(`No count returned for "${state}"`);
          counts[state] = count;
        }),
      );
      return counts;
    },
  });

  const {
    data: merchants,
    error: merchantError,
    refetch: retryMerchants,
  } = useMerchantOverview(days);

  const {
    data: broken,
    isLoading: brokenLoading,
    error: brokenError,
  } = useQuery({
    queryKey: ['broken-listings'],
    queryFn: async (): Promise<BrokenListing[]> => {
      const { data, error } = await untypedSupabase
        .from('marketplace_listings')
        .select(
          'id, title, merchant_domain, link_health, link_checked_at, external_url, affiliate_url, status',
        )
        .in('link_health', ['broken', 'timeout'])
        .order('link_checked_at', { ascending: false, nullsFirst: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as BrokenListing[];
    },
  });

  const runChecker = async () => {
    setRunning(true);
    try {
      const { error } = await supabase.functions.invoke('marketplace-link-checker', {
        body: { batch_size: 200 },
      });
      if (error) throw error;
      toast.success('Link check complete');
      queryClient.invalidateQueries({ queryKey: ['merchant-overview'] });
      queryClient.invalidateQueries({ queryKey: ['link-health-rollup'] });
      queryClient.invalidateQueries({ queryKey: ['broken-listings'] });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Run failed');
    } finally {
      setRunning(false);
    }
  };

  const merchantsWithIssues = (merchants ?? []).filter(
    (m) => Number(m.link_broken) + Number(m.link_timeout) + Number(m.link_redirect) > 0,
  );

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-15 font-semibold">Active-listing link health</h2>
        <Button onClick={runChecker} disabled={running} loading={running} variant="outline">
          Run link checker
        </Button>
      </div>

      <p className="mb-4 text-13 text-muted-foreground">
        Counts cover active listings only. The checker deactivates listings whose link stays broken,
        so those appear in the table below but not in these counts.
      </p>
      {rollupError && (
        <p role="alert" className="mb-4 text-13 text-destructive">
          Link-health counts are unavailable: {(rollupError as Error).message}
        </p>
      )}
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-5">
        {HEALTH_STATES.map((state) => (
          <Stat
            key={state}
            label={state}
            value={
              rollupLoading
                ? '…'
                : rollupError || rollup?.[state] == null
                  ? '—'
                  : rollup[state].toLocaleString()
            }
            hint={rollupError ? 'Unavailable' : undefined}
          />
        ))}
      </div>

      {merchantError && (
        <div role="status">
          Merchant statistics unavailable.{' '}
          <Button variant="outline" size="sm" onClick={() => void retryMerchants()}>
            Retry statistics
          </Button>
        </div>
      )}
      {merchantsWithIssues.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-4 text-15 font-semibold">By merchant</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Includes inactive listings. These counts can exceed the active totals above.
          </p>
          <Table variant="admin" stackOnMobile>
            <TableHeader>
              <TableRow>
                <TableHead>Merchant</TableHead>
                <TableHead className="text-right">OK</TableHead>
                <TableHead className="text-right">Redirect</TableHead>
                <TableHead className="text-right">Broken</TableHead>
                <TableHead className="text-right">Timeout</TableHead>
                <TableHead className="text-right">Unchecked</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {merchantsWithIssues.map((m) => (
                <TableRow key={m.merchant_id}>
                  <TableCell className="font-medium">{m.display_name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(m.link_ok).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(m.link_redirect).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(m.link_broken) > 0 ? (
                      <Badge variant="outline">{Number(m.link_broken)}</Badge>
                    ) : (
                      0
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(m.link_timeout).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {Number(m.link_unchecked).toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}

      <section>
        <h2 className="mb-1 text-15 font-semibold">Recently broken listings</h2>
        <p className="mb-4 text-13 text-muted-foreground">
          The 50 most recently checked listings that are broken or timed out, active or deactivated.
        </p>
        {brokenLoading ? (
          <AdminTextSkeleton lines={2} />
        ) : brokenError ? (
          <p role="alert" className="text-13 text-destructive">
            Broken listings are unavailable: {(brokenError as Error).message}
          </p>
        ) : !broken?.length ? (
          <p className="text-13 text-muted-foreground">No broken or timed-out links.</p>
        ) : (
          <Table variant="admin" stackOnMobile>
            <TableHeader>
              <TableRow>
                <TableHead>Listing</TableHead>
                <TableHead>Merchant</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Listing status</TableHead>
                <TableHead>Checked</TableHead>
                <TableHead className="text-right">Link</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {broken.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="max-w-[320px] truncate font-medium">{l.title}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {l.merchant_domain ?? '—'}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{l.link_health}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{l.status ?? '—'}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {l.link_checked_at ? new Date(l.link_checked_at).toLocaleDateString() : '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    {(l.external_url ?? l.affiliate_url) && (
                      <a
                        href={l.external_url ?? l.affiliate_url ?? '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open destination"
                      >
                        <ExternalLink className="ml-auto w-4 h-4" />
                      </a>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
