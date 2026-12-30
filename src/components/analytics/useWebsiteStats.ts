import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { supabase } from '@/integrations/supabase/client';

interface UmamiSession {
  session_id: string;
  hostname: string;
  browser: string;
  os: string;
  device: string;
  screen: string;
  language: string;
  country: string;
  city: string;
  created_at: string;
}

interface UmamiEvent {
  event_id: string;
  url_path: string;
  page_title: string;
  event_name: string;
  event_type: number;
  created_at: string;
  session: UmamiSession;
}

export interface TrafficRow {
  label: string;
  count: number;
}

interface UmamiStats {
  browserSources?: TrafficRow[];
  serverTraffic?: {
    breakdownStart: string | null;
    measured: number;
    lastFive: number;
    lastHour: number;
    daily: Record<string, number> | null;
    hourly: Record<string, number> | null;
    pages?: TrafficRow[];
    sources?: TrafficRow[];
    browsers?: TrafficRow[];
    devices?: TrafficRow[];
  };
  windowStart: string;
  windowEnd: string;
  measuredSessions: number;
  serverPageLoads?: number;
  serverCountries?: UmamiStats['topCountries'];
  serverStartedAt?: string | null;
  totalPageViews: number;
  totalSessions: number;
  uniqueVisitors: number;
  avgSessionDuration: number;
  bounceRate: number;
  lastHourViews?: number;
  lastHourSessions?: number;
  topPages: Array<{
    path: string;
    views: number;
    percentage: number;
  }>;
  topBrowsers: Array<{
    browser: string;
    count: number;
    percentage: number;
  }>;
  topCountries: Array<{
    latitude: number | null;
    longitude: number | null;
    country: string;
    count: number;
    percentage: number;
  }>;
  topDevices: Array<{
    device: string;
    count: number;
    percentage: number;
  }>;
  topLanguages: Array<{
    language: string;
    count: number;
    percentage: number;
  }>;
  topScreens: Array<{
    screen: string;
    count: number;
    percentage: number;
  }>;
  hourlyData: Array<{
    hour: string;
    views: number;
    sessions: number;
  }>;
  dailyData: Array<{
    date: string;
    views: number;
    sessions: number;
    visitors: number;
  }>;
  recentEvents: UmamiEvent[];
  liveVisitors: number;
}

export function useWebsiteStats(dateRange: string, deviceFilter = 'all', autoRefresh = false) {
  const { user, loading: authLoading } = useAuth();
  const { userRoles, loading: rolesLoading } = useAdminRoles();
  // The role loader can retain its previous result while the account changes.
  // Never treat that result as authorization for a different account.
  const adminId =
    !authLoading &&
    !rolesLoading &&
    user &&
    userRoles.some((role) => role.user_id === user.id && role.role === 'admin')
      ? user.id
      : null;
  const query = useQuery({
    queryKey: ['website-analytics', adminId, dateRange, deviceFilter],
    enabled: adminId !== null,
    retry: false,
    refetchInterval: autoRefresh ? 300000 : false,
    refetchOnMount: 'always',
    queryFn: async (): Promise<UmamiStats> => {
      // Manual refetch also runs disabled queries. Fail closed before any call.
      if (!adminId) throw new Error('Admin access required');
      const { data, error } = await supabase.functions.invoke('umami-dashboard', {
        body: { action: 'get_enhanced_stats', dateRange, deviceFilter, countryFilter: 'all' },
      });
      if (error) throw error;
      if (!data?.windowEnd || typeof data.totalPageViews !== 'number') {
        throw new Error('Missing website analytics');
      }
      return data;
    },
  });

  return {
    ...query,
    // A rejected refresh leaves the old result in React Query's cache.
    // Do not expose it to either dashboard or export after any error.
    data: adminId && query.isSuccess && query.isFetchedAfterMount ? query.data : undefined,
    isLoading:
      authLoading ||
      (Boolean(user) && rolesLoading) ||
      query.isLoading ||
      (adminId !== null && !query.isFetchedAfterMount && query.isFetching),
  };
}
