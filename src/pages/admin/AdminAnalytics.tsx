import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { Card } from '@/components/ui/card';
import { z } from 'zod';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/integrations/supabase/client';
import { UmamiAnalyticsDashboard } from '@/components/analytics/UmamiAnalyticsDashboard';
import { GrowthConversionDashboard } from '@/components/analytics/GrowthConversionDashboard';
import { WebPerformancePanel } from '@/components/analytics/WebPerformancePanel';
import {
  ArrowRight,
  RefreshCw,
  Users,
  Calendar,
  Building,
  MessageSquare,
  Star,
  BarChart3,
  Activity,
  TrendingUp,
  Filter,
} from '@/components/icons';

const count = z.number().int().nonnegative();
const platformStats = z.object({
  totalUsers: count,
  totalVenues: count,
  totalEvents: count,
  totalGroups: count,
  marketplaceItems: count,
  newsArticles: count,
});

const metrics = [
  [
    'totalUsers',
    'Total Users',
    'Registered accounts excluding test accounts',
    Users,
    '/admin/users',
  ],
  [
    'totalEvents',
    'Active Events',
    'Approved public events, ongoing or upcoming',
    Calendar,
    '/admin/content/events',
  ],
  [
    'totalVenues',
    'Catalog Venues',
    'Venues in public catalog',
    Building,
    '/admin/content/organizations',
  ],
  [
    'totalGroups',
    'Community Groups',
    'Non-archived groups',
    Users,
    '/admin/content/community_groups',
  ],
  [
    'marketplaceItems',
    'Marketplace Items',
    'Active listings',
    Star,
    '/admin/content/marketplace_listings',
  ],
  [
    'newsArticles',
    'News Articles',
    'Published, non-archived articles',
    MessageSquare,
    '/admin/content/news_articles',
  ],
] as const;

function PlatformOverview() {
  const {
    data: snapshot,
    isFetching: loading,
    isError: failed,
    refetch: refresh,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['admin-platform-stats'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_admin_platform_stats');
      if (error) throw error;
      return platformStats.parse(data);
    },
    retry: false,
  });

  return (
    <section aria-busy={loading} className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-15 font-semibold">Platform overview</h2>
          <p role="status" className="text-13 text-muted-foreground">
            {loading
              ? 'Updating counts…'
              : snapshot && `Updated ${new Date(dataUpdatedAt).toLocaleString()}`}
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={loading} onClick={() => void refresh()}>
          <RefreshCw size={14} />
          {failed ? 'Retry' : 'Refresh'}
        </Button>
      </div>
      {failed && (
        <p role="alert">
          {snapshot
            ? 'Refresh failed. Showing the last successful counts.'
            : 'Platform statistics unavailable.'}
        </p>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {metrics.map(([key, label, description, Icon, to]) =>
          snapshot ? (
            <Link key={key} to={to} className="group rounded-element no-underline">
              <Card hoverable className="h-full p-4 md:p-6">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <Icon size={18} />
                  <ArrowRight size={15} className="group-hover:text-foreground" />
                </div>
                <h3 className="mt-4 text-sm font-medium">{label}</h3>
                <p className="text-headline font-bold tabular-nums break-words">
                  {snapshot[key].toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{description}</p>
              </Card>
            </Link>
          ) : (
            loading && (
              <Card aria-hidden key={key} className="h-40 motion-safe:animate-pulse bg-muted" />
            )
          ),
        )}
      </div>
    </section>
  );
}

export default function AdminAnalytics() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? '';
  return (
    <div>
      <AdminArchetypeHeader className="mb-8" title="Analytics" />

      <Tabs
        value={['growth', 'speed', 'umami'].includes(tab) ? tab : 'platform'}
        onValueChange={(value) => {
          const next = new URLSearchParams(params);
          next.set('tab', value);
          setParams(next);
        }}
        className="flex flex-col gap-6"
      >
        <TabsList className="grid h-auto w-full grid-cols-2 lg:grid-cols-4">
          <TabsTrigger value="platform" className="flex gap-2 items-center">
            <BarChart3 size={16} />
            <span className="xl:hidden">Platform</span>
            <span className="hidden xl:inline">Platform Analytics</span>
          </TabsTrigger>
          <TabsTrigger value="growth" className="flex gap-2 items-center">
            <Filter size={16} />
            <span className="xl:hidden">Growth</span>
            <span className="hidden xl:inline">Growth &amp; Conversion</span>
          </TabsTrigger>
          <TabsTrigger value="umami" className="flex gap-2 items-center">
            <TrendingUp size={16} />
            <span className="xl:hidden">Website</span>
            <span className="hidden xl:inline">Website Analytics</span>
          </TabsTrigger>
          <TabsTrigger value="speed" className="flex gap-2 items-center">
            <Activity size={16} />
            Speed
          </TabsTrigger>
        </TabsList>

        <TabsContent value="platform" className="flex flex-col gap-6">
          <PlatformOverview />
        </TabsContent>

        <TabsContent value="speed">
          <WebPerformancePanel />
        </TabsContent>

        <TabsContent value="growth">
          <GrowthConversionDashboard />
        </TabsContent>

        <TabsContent value="umami">
          <UmamiAnalyticsDashboard />
        </TabsContent>
      </Tabs>
    </div>
  );
}
