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
import { BarChart3, Handshake, Link2, QrCode, Search, Send, StickyNote } from '@/components/icons';
import type { LucideIcon } from '@/components/icons';
import { useFlyerCampaigns, useFlyerScanReport } from '@/hooks/useFlyerCampaigns';
import { usePrivateMarketingFiles } from '@/hooks/usePrivateMarketingFiles';
import {
  FLYER_KIND_LABEL,
  type FlyerCampaign,
  type FlyerDesign,
  type FlyerKind,
  FLYER_KINDS,
} from '@/lib/redirects/flyer';
import { ReferenceStickerBuilder } from '@/components/admin/redirects/ReferenceStickerBuilder';
import { cn } from '@/lib/utils';

const DESIGN: Record<FlyerDesign, { label: string; dot: string }> = {
  main: { label: 'Start page', dot: 'bg-track-pink' },
  events: { label: 'Events', dot: 'bg-track-blue' },
  venues: { label: 'Venues', dot: 'bg-track-green' },
  help: { label: 'Help', dot: 'bg-track-yellow' },
  pride: { label: 'Pride', dot: 'intersection-gradient' },
  rights: { label: 'Rights', dot: 'bg-track-yellow' },
  travel: { label: 'Travel', dot: 'bg-track-blue' },
  shop: { label: 'Shop', dot: 'bg-track-green' },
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
    description: 'Open newsletters, campaigns and journeys in Inbox',
    to: '/admin/email',
    icon: Send,
  },
  {
    label: 'Affiliate',
    description: 'Open partner programmes and revenue in Inbox',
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

const HANKY_DIR = '/downloads/hanky-codes';
const PRINT_FILES = [
  ...(['left', 'right'] as const).map((side) => ({
    id: `hanky-${side}`,
    label: `Hanky codes · hanky on the ${side}`,
    alt: `All 26 hanky code stickers, hanky on the ${side}`,
    preview: `${HANKY_DIR}/hanky-codes-${side}-preview.webp`,
    sheets: [
      { label: 'Sheet 1 · 15 stickers', href: `${HANKY_DIR}/hanky-codes-${side}-sheet-1.pdf` },
      { label: 'Sheet 2 · 11 stickers', href: `${HANKY_DIR}/hanky-codes-${side}-sheet-2.pdf` },
    ],
    adminOnly: false,
  })),
  ...(
    [
      ['pride-flags', 'Pride flags · waving', 24],
      ['queer-symbols', 'Historical queer symbols', 20],
      ['gender-symbols', 'Gender symbols', 20],
      ['scene-icons', 'Scene icons', 20],
      ['kink-symbols', 'Kink symbols · set 1', 20],
      ['kink-symbols-2', 'Kink symbols · set 2', 20],
      ['kink-symbols-3', 'Kink symbols · set 3', 20],
      ['slogan-stickers', 'Slogan stickers · set 1', 20],
      ['slogan-stickers-2', 'Slogan stickers · set 2', 20],
    ] as const
  ).map(([id, label, count]) => ({
    id,
    label,
    alt: `Sheet of ${count} ${label.toLowerCase()} stickers`,
    preview: `/downloads/${id}/${id}-preview.webp`,
    sheets: [{ label: `Sheet · ${count} stickers`, href: `/downloads/${id}/${id}-sheet.pdf` }],
    adminOnly: false,
  })),
  // 18+ sheets live in the private bucket: admins get signed URLs, nobody gets a public one.
  ...(
    [
      ['slogan-stickers-18', 'Slogan stickers · 18+ · set 1'],
      ['slogan-stickers-18-2', 'Slogan stickers · 18+ · set 2'],
      ['slogan-stickers-18-3', 'Slogan stickers · 18+ · set 3'],
    ] as const
  ).map(([id, label]) => ({
    id,
    label,
    alt: `Sheet of 20 ${label.toLowerCase()} stickers`,
    preview: `${id}/${id}-preview.webp`,
    sheets: [{ label: 'Sheet · 20 stickers', href: `${id}/${id}-sheet.pdf` }],
    adminOnly: true,
  })),
];
const PRIVATE_PREVIEWS = PRINT_FILES.filter((f) => f.adminOnly).map((f) => f.preview);
const PRIVATE_SHEETS = PRINT_FILES.filter((f) => f.adminOnly).flatMap((f) =>
  f.sheets.map((s) => s.href),
);

const dateFormat = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export default function AdminMarketing() {
  const campaigns = useFlyerCampaigns();
  const privateFiles = usePrivateMarketingFiles(PRIVATE_PREVIEWS, PRIVATE_SHEETS);
  const fileUrl = (path: string, adminOnly: boolean) =>
    adminOnly ? privateFiles.data?.[path] : path;
  const rows = useMemo(() => campaigns.data ?? [], [campaigns.data]);
  const ids = useMemo(() => rows.map((row) => row.id), [rows]);
  const report = useFlyerScanReport(ids);
  const [flyer, setFlyer] = useState<{ reprint?: FlyerReprint; initialKind?: FlyerKind } | null>(
    null,
  );
  const [stickers, setStickers] = useState<'flags' | 'hanky' | null>(null);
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
              Print templates
            </Button>
            <Button variant="outline" onClick={() => setLinkOpen(true)}>
              <Link2 size={16} aria-hidden />
              New tracked link
            </Button>
          </div>
        }
      />

      <section aria-labelledby="print-templates" className="mt-4 mb-8">
        <h2 id="print-templates" className="font-sans text-title font-bold">
          Print templates
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Flyers, stickers and posters with tracked QR codes. Standard FLYERALARM formats with
          bleed.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {FLYER_KINDS.map((kind) => (
            <Button key={kind} variant="outline" onClick={() => setFlyer({ initialKind: kind })}>
              {FLYER_KIND_LABEL[kind]}
            </Button>
          ))}
          <Button variant="outline" onClick={() => setStickers('flags')}>
            Flag stickers
          </Button>
          <Button variant="outline" onClick={() => setStickers('hanky')}>
            Hanky code stickers
          </Button>
        </div>
      </section>

      <section aria-labelledby="print-ready-files" className="mb-8">
        <h2 id="print-ready-files" className="font-sans text-title font-bold">
          Print-ready files
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Die-cut stickers for FLYERALARM &ldquo;Etiketten auf A4 Bogen &ndash; Freiform&rdquo;:
          PDF/X-4 with the &ldquo;Cutkontur&rdquo; spot colour. Hanky codes need two sheets; every
          other set fits on one, with the most popular designs repeated to fill it. Order each sheet
          as its own design.
        </p>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {PRINT_FILES.map((set) => (
            <li key={set.id} className="rounded-container bg-card p-4">
              {fileUrl(set.preview, set.adminOnly) ? (
                <img
                  src={fileUrl(set.preview, set.adminOnly)}
                  alt={set.alt}
                  loading="lazy"
                  className="w-full rounded-element"
                />
              ) : (
                <Skeleton className="aspect-[1/1.4] w-full rounded-element" />
              )}
              <h3 className="mt-4 font-sans font-bold">{set.label}</h3>
              {set.adminOnly && privateFiles.isError && (
                <p role="alert" className="mt-1 text-sm text-destructive">
                  This file could not be loaded.
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {set.sheets.map((sheet) => {
                  const href = fileUrl(sheet.href, set.adminOnly);
                  return href ? (
                    <Button key={sheet.href} variant="outline" asChild>
                      <a href={href} download>
                        {sheet.label}
                      </a>
                    </Button>
                  ) : (
                    <Button key={sheet.href} variant="outline" disabled>
                      {sheet.label}
                    </Button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-4 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="flyer-campaigns" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="flyer-campaigns" className="font-sans text-title font-bold">
              Print campaigns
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
              <span className="sr-only">Loading print campaigns</span>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : campaigns.isError ? (
            <div role="alert" className="rounded-container bg-card p-6">
              <p className="font-semibold">Print campaigns could not be loaded.</p>
              <p className="mt-1 text-sm text-muted-foreground">{campaigns.error.message}</p>
              <Button variant="outline" className="mt-4" onClick={() => void campaigns.refetch()}>
                Try again
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <AdminEmpty
              noun="print campaigns"
              icon={StickyNote}
              className="rounded-container bg-card"
              description="Each print run gets its own tracked link for the city where it is handed out, so you can see which city scans."
              action={
                <Button onClick={() => setFlyer({})}>
                  <StickyNote size={16} aria-hidden />
                  Print your first template
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border rounded-container bg-card">
              {rows.map((row) => (
                <CampaignRow
                  key={row.id}
                  row={row}
                  onReprint={() =>
                    setFlyer({
                      reprint: {
                        shortUrl: row.shortUrl,
                        design: row.design,
                        kind: row.kind,
                        lang: row.lang,
                      },
                    })
                  }
                />
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-8">
          {rows.length > 0 && (
            <section aria-labelledby="scan-cities">
              <h2 id="scan-cities" className="font-sans text-title font-bold">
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
            <h2 id="more-tools" className="mb-2 font-sans text-title font-bold">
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

      {flyer && (
        <RedirectFlyerBuilder
          reprint={flyer.reprint}
          initialKind={flyer.initialKind}
          onClose={() => setFlyer(null)}
        />
      )}
      {stickers && (
        <ReferenceStickerBuilder collection={stickers} onClose={() => setStickers(null)} />
      )}
      {linkOpen && <RedirectLinkBuilder seed={null} onClose={() => setLinkOpen(false)} />}
    </div>
  );
}

function CampaignRow({ row, onReprint }: { row: FlyerCampaign; onReprint: () => void }) {
  const design = DESIGN[row.design];
  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4 sm:flex-nowrap',
        !row.enabled && 'text-muted-foreground',
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <span
          className={cn('h-3 w-3 shrink-0 rounded-full border border-track-ring', design.dot)}
          aria-hidden
        />
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {row.city || row.slug}
            {row.spot && <span className="font-normal text-muted-foreground"> · {row.spot}</span>}
          </span>
          <span className="block text-sm text-muted-foreground">
            {design.label} · {FLYER_KIND_LABEL[row.kind]} ·{' '}
            {row.lang === 'en' ? 'English' : 'Deutsch'}
            {!row.enabled && ' · disabled'}
            <span className="hidden sm:inline">
              {' '}
              · {dateFormat.format(new Date(row.createdAt))}
            </span>
          </span>
        </span>
      </span>
      <span className="text-right tabular-nums">
        <span className="block font-semibold">{row.scans}</span>
        <span className="block text-xs text-muted-foreground">
          {row.scans === 1 ? 'scan' : 'scans'}
        </span>
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={onReprint}
        aria-label={`Reprint the ${design.label} ${FLYER_KIND_LABEL[row.kind].toLowerCase()} for ${row.city || row.slug}`}
      >
        Reprint
      </Button>
    </li>
  );
}
