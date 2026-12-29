import { useEffect, useState } from 'react';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { z } from 'zod';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/integrations/supabase/client';
import { UmamiAnalyticsDashboard } from '@/components/analytics/UmamiAnalyticsDashboard';
import { GrowthConversionDashboard } from '@/components/analytics/GrowthConversionDashboard';
import { WebPerformancePanel } from '@/components/analytics/WebPerformancePanel';
import {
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

export default function AdminAnalytics() {
  const [stats, setStats] = useState<z.infer<typeof platformStats> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchStats() {
      try {
        const { data, error } = await supabase.rpc('get_admin_platform_stats');
        if (error) throw error;
        setStats(platformStats.parse(data));
      } catch (error) {
        console.error('Error fetching analytics stats:', error);
      } finally {
        setLoading(false);
      }
    }
    void fetchStats();
  }, []);

  return (
    <div>
      <AdminArchetypeHeader className="mb-8" title="Analytics" />

      <Tabs defaultValue="platform" className="flex flex-col gap-6">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="platform" className="flex gap-2 items-center">
            <BarChart3 size={16} />
            <span className="sm:hidden">Platform</span>
            <span className="hidden sm:inline">Platform Analytics</span>
          </TabsTrigger>
          <TabsTrigger value="growth" className="flex gap-2 items-center">
            <Filter size={16} />
            <span className="sm:hidden">Growth</span>
            <span className="hidden sm:inline">Growth &amp; Conversion</span>
          </TabsTrigger>
          <TabsTrigger value="umami" className="flex gap-2 items-center">
            <TrendingUp size={16} />
            <span className="sm:hidden">Website</span>
            <span className="hidden sm:inline">Website Analytics</span>
          </TabsTrigger>
          <TabsTrigger value="speed" className="flex gap-2 items-center">
            <Activity size={16} />
            Speed
          </TabsTrigger>
        </TabsList>

        <TabsContent value="platform" className="flex flex-col gap-6">
          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 md:gap-6">
              {[...Array(6)].map((_, i) => (
                <Card key={i}>
                  <CardHeader>
                    <div className="h-4 bg-muted rounded-element w-3/4" />
                    <div className="h-8 bg-muted rounded-element w-1/2" />
                  </CardHeader>
                </Card>
              ))}
            </div>
          ) : !stats ? (
            <p role="alert">Platform statistics unavailable. Reload to try again.</p>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 md:gap-6">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Total Users</CardTitle>
                  <Users size={16} className="text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-headline font-bold">{stats.totalUsers.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">
                    Registered accounts excluding test accounts
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Active Events</CardTitle>
                  <Calendar size={16} className="text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-headline font-bold">{stats.totalEvents.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">
                    Approved public events, ongoing or upcoming
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Catalog Venues</CardTitle>
                  <Building size={16} className="text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-headline font-bold">{stats.totalVenues.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Venues in public catalog</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Community Groups</CardTitle>
                  <Users size={16} className="text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-headline font-bold">{stats.totalGroups.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Non-archived groups</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Marketplace Items</CardTitle>
                  <Star size={16} className="text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-headline font-bold">
                    {stats.marketplaceItems.toLocaleString()}
                  </p>
                  <p className="text-xs text-muted-foreground">Active listings</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">News Articles</CardTitle>
                  <MessageSquare size={16} className="text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-headline font-bold">{stats.newsArticles.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Published, non-archived articles</p>
                </CardContent>
              </Card>
            </div>
          )}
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
