import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { UmamiAnalyticsDashboard } from '../UmamiAnalyticsDashboard';
import { GrowthConversionDashboard } from '../GrowthConversionDashboard';

const { invoke, rpc, auth } = vi.hoisted(() => ({
  invoke: vi.fn(),
  rpc: vi.fn(),
  auth: { userId: 'admin-a', roleUserId: 'admin-a', isAdmin: true },
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: auth.userId }, loading: false }),
}));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({
    loading: false,
    userRoles: [{ user_id: auth.roleUserId, role: auth.isAdmin ? 'admin' : 'editor' }],
  }),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: { rpc } }));
vi.mock('@/hooks/useSearchIntelligence', () => ({
  callSearchIntelligence: async () => ({
    success: true,
    data: { total: 0, distinct_q: 0, ctr_pct: 0, zero_pct: 0 },
  }),
}));
vi.mock('@/lib/webglSupport', () => ({ isWebglSupported: () => false }));
vi.mock('maplibre-gl', () => ({ setWorkerUrl: vi.fn() }));
vi.mock('../TravelMeetFunnel', () => ({ TravelMeetFunnel: () => null }));
vi.mock('recharts', () => ({
  ResponsiveContainer: () => null,
  XAxis: () => null,
  YAxis: () => null,
  AreaChart: () => null,
  BarChart: () => null,
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  auth.userId = 'admin-a';
  auth.roleUserId = 'admin-a';
  auth.isAdmin = true;
});
function show(page: React.ReactNode) {
  return render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        {page}
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const report = {
  windowStart: '2026-12-22T10:30:00Z',
  windowEnd: '2026-12-29T10:30:00Z',
  serverPageLoads: 958,
  serverStartedAt: '2026-12-27T07:30:00Z',
  totalPageViews: 614,
  totalSessions: 201,
  uniqueVisitors: 180,
  measuredSessions: 102,
  avgSessionDuration: 90,
  bounceRate: 49,
  liveVisitors: 1,
  topCountries: [],
  topScreens: [],
  topBrowsers: [],
  topDevices: [],
  topPages: [],
  dailyData: [],
  hourlyData: [],
  recentEvents: [],
};
it('shows scope, exact rolling window and measured duration', async () => {
  invoke.mockResolvedValue({ data: report });
  show(<UmamiAnalyticsDashboard />);
  expect(await screen.findByText('614')).toBeTruthy();
  expect(screen.getByText(/excluding admin pages/)).toBeTruthy();
  expect(screen.getByText(/2026-12-22 10:30 – 2026-12-29 10:30 UTC/)).toBeTruthy();
  expect(screen.getByText('Server page views')).toBeTruthy();
  expect(screen.getByText('958')).toBeTruthy();
  expect(screen.getByText('Partial data since 2026-12-27 07:30 UTC')).toBeTruthy();
  expect(screen.getByText('Browser page views')).toBeTruthy();
  expect(screen.getByText('49%')).toBeTruthy();
  expect(screen.getByText('1m 30s')).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith('umami-dashboard', {
    body: expect.objectContaining({ dateRange: '7d', deviceFilter: 'all' }),
  });
});
it('explains why this browser skips internal views when Do Not Track is on', async () => {
  vi.stubGlobal('doNotTrack', '1');
  invoke.mockResolvedValue({ data: report });
  show(<UmamiAnalyticsDashboard />);
  expect(await screen.findByText(/Do Not Track is on in this browser/)).toBeTruthy();
});
it('rejects unconfigured zero payloads', async () => {
  invoke.mockResolvedValue({ data: { totalPageViews: 0 } });
  show(<UmamiAnalyticsDashboard />);
  expect(await screen.findByText('Analytics Unavailable')).toBeTruthy();
});
it('keeps raw counts separate from same-account conversion and missing search denominators', async () => {
  invoke.mockResolvedValue({ data: report });
  rpc.mockImplementation(async (name: string) => ({
    data:
      name === 'growth_funnel_summary'
        ? {
            savers: 1,
            planners: 0,
            clickers: 0,
            saves: 18,
            trip_adds: 1,
            booking_clicks: 0,
            impressions: 0,
            save_to_trip_pct: 0,
            trip_to_booking_pct: null,
            affiliate_ctr_pct: null,
          }
        : [],
  }));
  show(<GrowthConversionDashboard />);
  expect(await screen.findByText('18')).toBeTruthy();
  expect(await screen.findByText('614')).toBeTruthy();
  expect(screen.getByText('0 of 1 savers')).toBeTruthy();
  expect(screen.getAllByText('0%')).toHaveLength(2);
  expect(screen.getByText('No planners to convert')).toBeTruthy();
  expect(screen.getByText(/1 dropped off/)).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith('umami-dashboard', {
    body: expect.objectContaining({ dateRange: '30d', deviceFilter: 'all' }),
  });
});

it('lists countries beyond the top five and keeps unlocated sessions visible', async () => {
  const topCountries = [
    'Switzerland',
    'Germany',
    'France',
    'Italy',
    'Spain',
    'Japan',
    'Unknown',
  ].map((country, i) => ({
    country,
    count: 7 - i,
    percentage: i === 6 ? 0 : 5,
    latitude: i === 6 ? null : 40,
    longitude: i === 6 ? null : 10,
  }));
  invoke.mockResolvedValue({ data: { ...report, topCountries } });
  show(<UmamiAnalyticsDashboard />);
  const tab = await screen.findByRole('tab', { name: 'Geography' });
  fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
  expect(await screen.findByText('Japan')).toBeTruthy();
  expect(screen.getByText('Unknown')).toBeTruthy();
  expect(screen.getByText('<1% of sessions')).toBeTruthy();
});

it('switches geography between anonymous loads and consented sessions without mixing them', async () => {
  const row = { count: 1, percentage: 100, latitude: null, longitude: null };
  invoke.mockResolvedValue({
    data: {
      ...report,
      serverPageLoads: 2,
      totalSessions: 1,
      serverCountries: [
        { ...row, country: 'Canada', percentage: 50 },
        { ...row, country: 'Not collected', percentage: 50 },
      ],
      topCountries: [{ ...row, country: 'Japan' }],
    },
  });
  show(<UmamiAnalyticsDashboard />);
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Geography' }), {
    button: 0,
    ctrlKey: false,
  });
  expect(await screen.findByText('Canada')).toBeTruthy();
  expect(screen.getByText('Not collected')).toBeTruthy();
  expect(screen.getAllByText('50% of page views')).toHaveLength(2);
  expect(screen.queryByText('Japan')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Browser sessions/ }));
  expect(await screen.findByText('Japan')).toBeTruthy();
  expect(screen.queryByText('Canada')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Server page views/ }));
  expect(await screen.findByText('Canada')).toBeTruthy();
});

it('shows measured server rankings beside consented data and keeps historical load counts separate', async () => {
  const row = (label: string) => [{ label, count: 5 }];
  invoke.mockResolvedValue({
    data: {
      ...report,
      topPages: [{ path: '/travel', views: 10 }],
      browserSources: row('m.example.com'),
      serverCountries: [{ country: 'Japan', latitude: 35, longitude: 139, count: 8 }],
      serverTraffic: {
        breakdownStart: '2026-12-28T07:15:00Z',
        measured: 10,
        pages: row('/city/berlin'),
        sources: row('example.com'),
        browsers: row('Firefox'),
        devices: row('tablet'),
        lastFive: 27,
        lastHour: 303,
      },
    },
  });
  show(<UmamiAnalyticsDashboard />);
  const open = async (name: string) =>
    fireEvent.mouseDown(await screen.findByRole('tab', { name }), { button: 0, ctrlKey: false });
  await open('Pages');
  expect(await screen.findByText('/city/berlin')).toBeTruthy();
  expect(screen.getByText('/travel')).toBeTruthy();
  expect(screen.getByText(/10 measured page views since 2026-12-28 07:15 UTC/)).toBeTruthy();
  expect(screen.getByText('50%')).toBeTruthy();
  await open('Traffic Sources');
  expect(await screen.findByText('example.com')).toBeTruthy();
  expect(screen.getByText('m.example.com')).toBeTruthy();
  await open('Audience');
  expect(await screen.findByText('Japan')).toBeTruthy();
  await open('Technology');
  expect(await screen.findByText('Firefox')).toBeTruthy();
  expect(screen.getByText('tablet')).toBeTruthy();
  await open('Real-time');
  expect(await screen.findByText('303')).toBeTruthy();
  expect(screen.getByText('27')).toBeTruthy();
});

it.each([0, 20])('shows ordered conversion for %i savers over selected period', async (savers) => {
  invoke.mockResolvedValue({ data: report });
  rpc.mockImplementation(async (name: string) => ({
    data:
      name === 'growth_funnel_summary'
        ? {
            savers,
            planners: savers / 2,
            clickers: savers / 4,
            saves: 66,
            trip_adds: 22,
            booking_clicks: 12,
            impressions: 0,
            save_to_trip_pct: savers ? 50 : null,
            trip_to_booking_pct: savers ? 50 : null,
            affiliate_ctr_pct: null,
          }
        : [],
  }));
  render(
    <MemoryRouter initialEntries={['/admin/analytics?tab=growth&days=7']}>
      <QueryClientProvider client={new QueryClient()}>
        <GrowthConversionDashboard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByText('66')).toBeTruthy();
  expect(rpc).toHaveBeenCalledWith('growth_funnel_summary', { p_days: 7 });
  if (!savers) {
    expect(screen.getByText(/No accounts saved/)).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  } else {
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText(/10 dropped off/)).toBeTruthy();
    expect(screen.getByText(/5 dropped off/)).toBeTruthy();
  }
});

it('compares only complete UTC days and handles empty baselines', async () => {
  const dailyData = [999, 10, 10, 10, 20, 20, 20, 999].map((views, i) => ({
    date: 'Dec ' + (22 + i),
    views,
    sessions: 0,
    visitors: 0,
  }));
  invoke.mockResolvedValue({ data: { ...report, dailyData } });
  show(<UmamiAnalyticsDashboard />);
  expect(await screen.findByText('Dec 26 – Dec 28 vs Dec 23 – Dec 25 UTC')).toBeTruthy();
  expect(screen.getByText('+100% · vs 30')).toBeTruthy();
  expect(screen.getByText('Session days')).toBeTruthy();
  expect(screen.getAllByText('vs 0')).toHaveLength(2);
});
it('opens saved device, period and website section from URL', async () => {
  invoke.mockResolvedValue({ data: report });
  render(
    <MemoryRouter
      initialEntries={['/admin/analytics?tab=umami&range=30d&device=mobile&report=pages']}
    >
      <QueryClientProvider client={new QueryClient()}>
        <UmamiAnalyticsDashboard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByText('Top Pages · Browser views')).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith('umami-dashboard', {
    body: expect.objectContaining({ dateRange: '30d', deviceFilter: 'mobile' }),
  });
});

it.each([401, 403, 500])('hides old report and export after refresh error %i', async (status) => {
  invoke
    .mockResolvedValueOnce({ data: report })
    .mockResolvedValueOnce({ error: { context: { status } } });
  show(<UmamiAnalyticsDashboard />);
  expect(await screen.findByText('614')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Export report' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('Analytics Unavailable')).toBeTruthy();
  expect(screen.queryByText('614')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Export report' })).toBeNull();
});

it('does not render cached report before fresh authorization on mount', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['website-analytics', 'admin-a', '7d', 'all'], report);
  invoke.mockResolvedValue({ error: { context: { status: 403 } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <UmamiAnalyticsDashboard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(screen.queryByText('614')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Export report' })).toBeNull();
  expect(await screen.findByText('Analytics Unavailable')).toBeTruthy();
});

it('fails closed through account switch and stale roles, without export or unauthorized fetch', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <UmamiAnalyticsDashboard />
      </QueryClientProvider>
    </MemoryRouter>
  );
  invoke.mockResolvedValueOnce({ data: report });
  const view = render(page());
  expect(await screen.findByText('614')).toBeTruthy();
  auth.userId = 'admin-b';
  // Roles still belong to the previous account; deny before fetching.
  view.rerender(page());
  expect(screen.queryByText('614')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Export report' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(invoke).toHaveBeenCalledTimes(1);
  auth.roleUserId = 'admin-b';
  invoke.mockResolvedValueOnce({ error: { context: { status: 403 } } });
  view.rerender(page());
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Analytics Unavailable')).toBeTruthy();
  expect(screen.queryByText('614')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Export report' })).toBeNull();
});
