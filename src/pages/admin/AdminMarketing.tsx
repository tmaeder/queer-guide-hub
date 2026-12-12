import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import {
  RedirectFlyerBuilder,
  type FlyerReprint,
} from '@/components/admin/redirects/RedirectFlyerBuilder';
import { RedirectLinkBuilder } from '@/components/admin/redirects/RedirectLinkBuilder';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { BarChart3, Handshake, Link2, QrCode, Search, Send, StickyNote } from '@/components/icons';
import type { LucideIcon } from '@/components/icons';
import { useFlyerCampaigns, useFlyerScanReport } from '@/hooks/useFlyerCampaigns';
import type { FlyerCampaign, FlyerDesign } from '@/lib/redirects/flyer';
import { cn } from '@/lib/utils';

const DESIGN: Record<FlyerDesign, { label: string; dot: string }> = {
  main: { label: 'Start page', dot: 'bg-track-pink' },
  events: { label: 'Events', dot: 'bg-track-blue' },
  venues: { label: 'Venues', dot: 'bg-track-green' },
  help: { label: 'Help', dot: 'bg-track-yellow' },
};

const MORE_TOOLS: Array<{ label: string; description: string; to: string; icon: LucideIcon }> = [
  {
    label: 'Short links & QR',
    description: 'Every short link, QR styling and logos',
    to: '/admin/content/redirects',
    icon: QrCode,
  },
  {
    label: 'Email',
    description: 'Newsletters, campaigns and journeys',
    to: '/admin/email',
    icon: Send,
  },
  {
    label: 'Affiliate',
    description: 'Partner programmes and revenue',
    to: '/admin/affiliate',
    icon: Handshake,
  },
  {
    label: 'SEO & sharing',
    description: 'Default titles and share images',
    to: '/admin/design?tab=seo',
    icon: Search,
  },
  {
    label: 'Site analytics',
    description: 'Visitors, growth and page speed',
    to: '/admin/analytics',
    icon: BarChart3,
  },
];

const dateFormat = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export default function AdminMarketing() {
  const campaigns = useFlyerCampaigns();
  const rows = useMemo(() => campaigns.data ?? [], [campaigns.data]);
  const ids = useMemo(() => rows.map((row) => row.id), [rows]);
  const report = useFlyerScanReport(ids);
  const [flyer, setFlyer] = useState<{ reprint?: FlyerReprint } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);

  const cities = new Set(rows.map((row) => row.city).filter(Boolean)).size;
  const scans30 = report.data?.totals.clicks;
  const scanCities = (report.data?.breakdowns.city ?? []).filter((c) => c.label).slice(0, 6);
  const topCount = scanCities[0]?.count ?? 0;

  return (
    <div className="min-w-0">
      <AdminArchetypeHeader
        title="Marketing"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setFlyer({})}>
              <StickyNote size={16} aria-hidden />
              Print flyers
            </Button>
            <Button variant="outline" onClick={() => setLinkOpen(true)}>
              <Link2 size={16} aria-hidden />
              New tracked link
            </Button>
          </div>
        }
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="flyer-campaigns" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="flyer-campaigns" className="text-title font-semibold">
              Flyer campaigns
            </h2>
            {rows.length > 0 && (
              <p className="text-sm tabular-nums text-muted-foreground">
                {rows.length} {rows.length === 1 ? 'link' : 'links'} in {cities}{' '}
                {cities === 1 ? 'city' : 'cities'}
                {typeof scans30 === 'number' && <> · {scans30} QR scans in the last 30 days</>}
              </p>
            )}
          </div>

          {campaigns.isPending ? (
            <div className="space-y-2" aria-busy="true">
              <span className="sr-only">Loading flyer campaigns</span>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : campaigns.isError ? (
            <div role="alert" className="rounded-container bg-card p-6">
              <p className="font-semibold">Flyer campaigns could not be loaded.</p>
              <p className="mt-1 text-sm text-muted-foreground">{campaigns.error.message}</p>
              <Button variant="outline" className="mt-4" onClick={() => void campaigns.refetch()}>
                Try again
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <AdminEmpty
              noun="flyers"
              icon={StickyNote}
              className="rounded-container bg-card"
              description="Each print run gets its own tracked link for the city where it is handed out, so you can see which city scans."
              action={
                <Button onClick={() => setFlyer({})}>
                  <StickyNote size={16} aria-hidden />
                  Print your first flyer
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-container bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Flyer</TableHead>
                    <TableHead>Handed out in</TableHead>
                    <TableHead className="text-right">Scans</TableHead>
                    <TableHead className="hidden sm:table-cell">Created</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <CampaignRow
                      key={row.id}
                      row={row}
                      onReprint={() =>
                        setFlyer({
                          reprint: { shortUrl: row.shortUrl, design: row.design, lang: row.lang },
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        <aside className="space-y-8">
          {rows.length > 0 && (
            <section aria-labelledby="scan-cities">
              <h2 id="scan-cities" className="text-title font-semibold">
                Where people scan
              </h2>
              <p className="mb-4 text-sm text-muted-foreground">Scanner location, last 30 days.</p>
              {report.isPending ? (
                <Skeleton className="h-24 w-full" />
              ) : report.isError ? (
                <p className="text-sm text-muted-foreground">Scan locations are unavailable.</p>
              ) : scanCities.length === 0 ? (
                <AdminEmpty variant="inline" noun="QR scans in the last 30 days" />
              ) : (
                <ol className="space-y-4">
                  {scanCities.map((c) => (
                    <li key={c.label} className="text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="min-w-0 truncate">{c.label}</span>
                        <span className="tabular-nums text-muted-foreground">{c.count}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-muted" aria-hidden>
                        <div
                          className="h-full rounded-full bg-foreground"
                          style={{ width: `${Math.max(4, (c.count / topCount) * 100)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          <nav aria-labelledby="more-tools">
            <h2 id="more-tools" className="mb-2 text-title font-semibold">
              More tools
            </h2>
            <ul className="divide-y divide-border">
              {MORE_TOOLS.map((tool) => {
                const Icon = tool.icon;
                return (
                  <li key={tool.label}>
                    <Link
                      to={tool.to}
                      className="flex items-center gap-4 py-4 no-underline hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Icon size={18} className="shrink-0" aria-hidden />
                      <span className="min-w-0">
                        <span className="block font-semibold">{tool.label}</span>
                        <span className="block text-sm text-muted-foreground">
                          {tool.description}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>
      </div>

      {flyer && <RedirectFlyerBuilder reprint={flyer.reprint} onClose={() => setFlyer(null)} />}
      {linkOpen && <RedirectLinkBuilder seed={null} onClose={() => setLinkOpen(false)} />}
    </div>
  );
}

function CampaignRow({ row, onReprint }: { row: FlyerCampaign; onReprint: () => void }) {
  const design = DESIGN[row.design];
  return (
    <TableRow className={cn(!row.enabled && 'text-muted-foreground')}>
      <TableCell>
        <span className="flex items-center gap-2">
          <span
            className={cn('h-3 w-3 shrink-0 rounded-full border border-track-ring', design.dot)}
            aria-hidden
          />
          <span className="font-semibold">{design.label}</span>
          <span className="text-xs uppercase text-muted-foreground">{row.lang}</span>
          {!row.enabled && <span className="text-xs">(disabled)</span>}
        </span>
      </TableCell>
      <TableCell>
        {row.city || '—'}
        {row.spot && <span className="text-muted-foreground"> · {row.spot}</span>}
      </TableCell>
      <TableCell className="text-right tabular-nums">{row.scans}</TableCell>
      <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
        {dateFormat.format(new Date(row.createdAt))}
      </TableCell>
      <TableCell className="text-right">
        <Button
          variant="outline"
          size="sm"
          onClick={onReprint}
          aria-label={`Reprint the ${design.label} flyer for ${row.city || row.slug}`}
        >
          Reprint
        </Button>
      </TableCell>
    </TableRow>
  );
}
