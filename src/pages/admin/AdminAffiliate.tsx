/**
 * /admin/affiliate — the affiliate cockpit, network analytics only.
 *
 * Performance  clicks/impressions/CTR by surface × partner × vertical
 * Revenue      realized commissions (affiliate_conversions ← Awin/TP/Amazon)
 * Link health  marketplace link-rot rollup (marketplace-link-checker)
 *
 * The per-business registries that used to live here — Merchants and Partners —
 * moved into the Business console (/admin/business), which owns businesses;
 * this page keeps only what is network-level. Both old tab URLs redirect.
 */

import { Navigate, useSearchParams } from 'react-router';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PerformancePanel } from '@/components/admin/affiliate/PerformancePanel';
import { RevenuePanel } from '@/components/admin/affiliate/RevenuePanel';
import { LinkHealthPanel } from '@/components/admin/affiliate/LinkHealthPanel';
import { RegistryDriftCard } from '@/components/admin/affiliate/RegistryDriftCard';

const TABS = ['performance', 'revenue', 'link-health'] as const;
type Tab = (typeof TABS)[number];

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

const VERTICALS = [
  { value: 'all', label: 'All verticals' },
  { value: 'shopping', label: 'Shopping only' },
];

const HEADERS: Record<Tab, { title: string; subtitle: string }> = {
  performance: {
    title: 'Affiliate performance',
    subtitle: 'Clicks attributed by surface. Which part of the product earns.',
  },
  revenue: {
    title: 'Affiliate revenue',
    subtitle: 'Realized commissions reconciled from Awin, Travelpayouts and Amazon.',
  },
  'link-health': {
    title: 'Link health',
    subtitle: 'Outbound link rot across marketplace listings, swept daily.',
  },
};

export default function AdminAffiliate() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  // Period and vertical live in the URL beside the tab, so a filtered view can
  // be shared, bookmarked and restored on reload. Defaults stay out of the URL.
  const days = PERIODS.some((p) => p.value === searchParams.get('days'))
    ? (searchParams.get('days') as string)
    : '30';
  const vertical = VERTICALS.some((v) => v.value === searchParams.get('vertical'))
    ? (searchParams.get('vertical') as string)
    : 'all';
  const setParam = (key: 'tab' | 'days' | 'vertical', value: string, fallback: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === fallback) next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };
  const setDays = (v: string) => setParam('days', v, '30');
  const setVertical = (v: string) => setParam('vertical', v, 'all');

  // Absorbed by the Business console — keep the old deep links working.
  if (rawTab === 'merchants')
    return <Navigate to="/admin/content/organizations?tab=merchants" replace />;
  if (rawTab === 'partners')
    return <Navigate to="/admin/content/organizations?tab=partners" replace />;

  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : 'performance';

  return (
    <div>
      <AdminArchetypeHeader
        title={HEADERS[tab].title}
        actions={
          <div className="flex gap-2">
            {tab === 'performance' && (
              <Select value={vertical} onValueChange={setVertical}>
                <SelectTrigger className="w-40" aria-label="Vertical">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VERTICALS.map((v) => (
                    <SelectItem key={v.value} value={v.value}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="w-44" aria-label="Period">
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
        }
      />

      {/* Kept as body copy, per tab. These are not orientation: they state
        PROVENANCE and CADENCE — "reconciled from Awin, Travelpayouts and
        Amazon", "swept daily", "clicks attributed by surface". Someone reading
        commission figures needs to know which networks they came from and how
        fresh they are. */}
      <p className="m-0 max-w-reading text-13 leading-relaxed text-muted-foreground">
        {HEADERS[tab].subtitle}
      </p>

      <Tabs value={tab} onValueChange={(v) => setParam('tab', v, 'performance')} className="mb-6">
        <TabsList>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="revenue">Revenue</TabsTrigger>
          <TabsTrigger value="link-health">Link health</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === 'performance' && <PerformancePanel days={days} vertical={vertical} />}
      {tab === 'revenue' && <RevenuePanel days={days} />}
      {tab === 'link-health' && (
        <>
          {/* /go registry drift is network-level ops, not a per-business concern. */}
          <RegistryDriftCard />
          <LinkHealthPanel days={days} />
        </>
      )}
    </div>
  );
}
