import { isDoNotTrackEnabled } from '@/lib/analyticsConsent';
import { useWebsiteStats, type TrafficRow } from './useWebsiteStats';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import {
  Monitor,
  Users,
  Eye,
  Activity,
  Clock,
  Smartphone,
  TrendingUp,
  Download,
} from '@/components/icons';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  AreaChart,
  Area,
} from 'recharts';
import { UmamiMap } from './UmamiMap';
import { durationMs } from '@/lib/animation';

const formatDuration = (seconds: number) => {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

function TrafficRanking({
  title,
  description,
  rows = [],
  total,
}: {
  title: string;
  description: string;
  rows?: TrafficRow[];
  total: number;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!rows.length && (
          <p className="text-sm text-muted-foreground">No data for these filters yet.</p>
        )}
        {rows.map(({ label, count }, i) => {
          const pct = total ? (count * 100) / total : 0;
          return (
            <div key={label} className="flex items-center gap-4">
              <Badge variant="secondary">{i + 1}</Badge>
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-medium">{label}</p>
                <Progress value={pct} />
              </div>
              <div className="text-right tabular-nums">
                <p className="text-sm font-medium">{count.toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">
                  {pct > 0 && pct < 1 ? '<1' : Math.round(pct)}%
                </p>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

const reports = ['overview', 'pages', 'sources', 'audience', 'geography', 'technology', 'realtime'];

function TrafficComparison({
  days,
}: {
  days: { date: string; views: number; sessions: number; visitors: number }[];
}) {
  // The rolling range includes partial days at both ends.
  const complete = days.slice(1, -1);
  const size = complete.length >= 14 ? 7 : 3;
  if (complete.length < size * 2) return null;
  const recent = complete.slice(-size);
  const previous = complete.slice(-size * 2, -size);
  return (
    <section className="rounded-element bg-card shadow-soft p-4 space-y-4">
      <div>
        <h3 className="font-semibold">Browser traffic · Last {size} complete days</h3>
        <p className="text-sm text-muted-foreground">
          {recent[0].date} – {recent[size - 1].date} vs {previous[0].date} –{' '}
          {previous[size - 1].date} UTC
        </p>
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">
        {(
          [
            ['views', 'Page views'],
            ['sessions', 'Sessions'],
            ['visitors', 'Visitor days'],
          ] as const
        ).map(([key, label]) => {
          const current = recent.reduce((sum, day) => sum + day[key], 0);
          const prior = previous.reduce((sum, day) => sum + day[key], 0);
          const change = prior
            ? ((current - prior) / prior).toLocaleString(undefined, {
                style: 'percent',
                signDisplay: 'exceptZero',
                maximumFractionDigits: 1,
              })
            : null;
          return (
            <div key={key} className="flex items-baseline justify-between sm:block">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="flex flex-wrap items-baseline gap-2 tabular-nums">
                <strong className="text-xl">{current.toLocaleString()}</strong>
                <span className="text-sm">
                  {change && `${change} · `}vs {prior.toLocaleString()}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

export const UmamiAnalyticsDashboard = () => {
  const [params, setParams] = useSearchParams();
  const dateRange = ['7d', '30d', '90d'].find((value) => value === params.get('range')) ?? '7d';
  const deviceFilter =
    ['desktop', 'mobile', 'tablet'].find((value) => value === params.get('device')) ?? 'all';
  const report = reports.find((value) => value === params.get('report')) ?? 'overview';
  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next);
  }
  const [serverGeography, setServerGeography] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const {
    data: stats,
    isLoading: loading,
    isFetching: refreshing,
    isError,
    refetch,
  } = useWebsiteStats(dateRange, deviceFilter, autoRefresh);
  const handleRefresh = () => void refetch();

  const handleExport = () => {
    const exportData = { dateRange, deviceFilter, ...stats };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `analytics-${dateRange}-${deviceFilter}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[...Array(3)].map((_, i) => (
            <Card key={i}>
              <CardHeader>
                <div className="h-4 bg-accent rounded-badge w-3/4" />
                <div className="h-8 bg-accent rounded-badge w-1/2" />
              </CardHeader>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-4">
              <div className="p-2 bg-destructive/10 rounded-element">
                <Activity size={24} />
              </div>
              <div>
                <CardTitle>Analytics Unavailable</CardTitle>
                <CardDescription>Could not load website statistics.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-4">
              <div className="flex gap-2 mt-4">
                <Button
                  variant="outline"
                  onClick={handleRefresh}
                  loading={refreshing}
                  style={{ alignItems: 'center' }}
                  className="flex gap-2"
                >
                  Retry
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const server = stats.serverTraffic;
  const measured = server?.measured ?? 0;
  const coverage =
    server?.breakdownStart && Date.parse(server.breakdownStart) > Date.parse(stats.windowStart)
      ? ` since ${new Date(server.breakdownStart).toISOString().slice(0, 16).replace('T', ' ')} UTC`
      : '';
  const sample = `${measured.toLocaleString()} measured page views${coverage}.`;
  const daily = stats.dailyData.map((row, index) => {
    const day = Date.parse(stats.windowStart.slice(0, 10)) + index * 86400000;
    const covered = stats.serverStartedAt && day + 86400000 > Date.parse(stats.serverStartedAt);
    return { ...row, loads: covered && server ? (server.daily?.[row.date] ?? 0) : null };
  });
  const hourly = stats.hourlyData.map((row) => ({
    ...row,
    loads: server && stats.serverStartedAt ? (server.hourly?.[row.hour] ?? 0) : null,
  }));
  const showServer = serverGeography && stats.serverCountries != null;
  const countries = showServer ? (stats.serverCountries ?? []) : stats.topCountries;
  const unit = showServer ? 'page views' : 'sessions';

  return (
    <div className="flex flex-col gap-6">
      {isError && <p role="alert">Refresh failed. Showing last successful report.</p>}
      <div className="flex flex-wrap gap-4 items-center justify-between">
        <div>
          <h2 className="font-semibold">Website traffic excluding admin pages</h2>
          <p className="text-sm text-muted-foreground">
            Server views include full loads and internal navigation without analytics cookies.
            Browser views overlap with server views. Compare them separately. Sessions and visitor
            estimates use consented browser data.
          </p>
          {isDoNotTrackEnabled() && (
            <p className="text-sm font-medium">
              Do Not Track is on in this browser. Internal navigation is excluded, as are full loads
              that send the Do Not Track signal.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {new Date(stats.windowStart).toISOString().slice(0, 16).replace('T', ' ')} –{' '}
            {new Date(stats.windowEnd).toISOString().slice(0, 16).replace('T', ' ')} UTC
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">
            <span
              className="rounded-full"
              style={{
                width: 8,
                height: 8,
                backgroundColor: 'green',
              }}
            />
            {stats.liveVisitors} browser {stats.liveVisitors === 1 ? 'visitor' : 'visitors'} in last
            5 min
          </Badge>
          <Button variant="outline" size="sm" onClick={handleRefresh} loading={refreshing}>
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download size={12} />
            Export report
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 items-center">
        <Select value={dateRange} onValueChange={(value) => updateFilter('range', value)}>
          <SelectTrigger aria-label="Date range" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="30d">Last 30 days</SelectItem>
            <SelectItem value="90d">Last 90 days</SelectItem>
          </SelectContent>
        </Select>
        <Select value={deviceFilter} onValueChange={(value) => updateFilter('device', value)}>
          <SelectTrigger aria-label="Device" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All devices</SelectItem>
            <SelectItem value="desktop">Desktop</SelectItem>
            <SelectItem value="mobile">Mobile</SelectItem>
            <SelectItem value="tablet">Tablet</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant={autoRefresh ? 'default' : 'outline'}
          size="sm"
          aria-pressed={autoRefresh}
          onClick={() => setAutoRefresh(!autoRefresh)}
        >
          Auto-refresh {autoRefresh ? 'every 5 min' : 'off'}
        </Button>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Server page views</CardTitle>
            <Monitor size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {stats.serverStartedAt ? (stats.serverPageLoads?.toLocaleString() ?? '—') : '—'}
            </p>
            <p className="text-xs text-muted-foreground">
              Full loads and internal page changes. Excludes Do Not Track requests, known bots and
              tests.
            </p>
            {stats.serverStartedAt &&
              Date.parse(stats.serverStartedAt) > Date.parse(stats.windowStart) && (
                <p className="text-xs text-muted-foreground">
                  Partial data since{' '}
                  {new Date(stats.serverStartedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC
                </p>
              )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Browser page views</CardTitle>
            <Eye size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.totalPageViews.toLocaleString()}</p>
            <p className="text-xs text-muted-foreground">Only visitors who opted in</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sessions</CardTitle>
            <Users size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.totalSessions.toLocaleString()}</p>
            <p className="text-xs text-muted-foreground">30-minute sessions with a page view</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Visitor days</CardTitle>
            <Monitor size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.uniqueVisitors.toLocaleString()}</p>
            <p className="text-xs text-muted-foreground">
              Sum of daily visitor estimates. Repeat visits on different days count again.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Avg. Duration</CardTitle>
            <Clock size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {stats.measuredSessions ? formatDuration(stats.avgSessionDuration) : '—'}
            </p>
            <p className="text-xs text-muted-foreground">
              First to last view in {stats.measuredSessions} measured sessions
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Bounce Rate</CardTitle>
            <TrendingUp size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {stats.totalSessions ? `${stats.bounceRate}%` : '—'}
            </p>
            <p className="text-xs text-muted-foreground">Sessions with one page view</p>
          </CardContent>
        </Card>
      </div>

      {/* Charts and Analytics */}
      <Tabs
        value={report}
        onValueChange={(value) => updateFilter('report', value)}
        className="min-w-0"
      >
        <TabsList aria-label="Website reports">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="pages">Pages</TabsTrigger>
          <TabsTrigger value="sources">Traffic Sources</TabsTrigger>
          <TabsTrigger value="audience">Audience</TabsTrigger>
          <TabsTrigger value="geography">Geography</TabsTrigger>
          <TabsTrigger value="technology">Technology</TabsTrigger>
          <TabsTrigger value="realtime">Real-time</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <TrafficComparison days={stats.dailyData} />
          {/* Traffic Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Traffic Overview</CardTitle>
              <CardDescription>
                Server views, browser views and sessions by UTC day. First and last days are
                partial.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={320}>
                <AreaChart data={daily}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
                  <YAxis />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="views"
                    name="Browser views"
                    stroke="hsl(var(--track-blue))"
                    fill="hsl(var(--track-blue))"
                    fillOpacity={0.6}
                  />
                  <Area
                    type="monotone"
                    dataKey="sessions"
                    name="Browser sessions"
                    stroke="hsl(var(--track-pink))"
                    fill="hsl(var(--track-pink))"
                    fillOpacity={0.6}
                  />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="loads"
                    name="Server views"
                    stroke="hsl(var(--foreground))"
                    strokeWidth={2}
                    fill="none"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Hourly Pattern */}
          <Card>
            <CardHeader>
              <CardTitle>Hourly Traffic Pattern</CardTitle>
              <CardDescription>Totals by UTC hour across selected days</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={hourly}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="hour" />
                  <Legend />
                  <Bar dataKey="loads" name="Server views" fill="hsl(var(--foreground))" />
                  <YAxis />
                  <Tooltip />
                  <Bar
                    dataKey="views"
                    name="Browser views"
                    fill="hsl(var(--track-blue))"
                    animationDuration={durationMs.reveal}
                    animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pages">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <TrafficRanking
              title="Top Pages · Server views"
              description={
                sample + ' Private routes are grouped. Language variants share one path.'
              }
              rows={server?.pages}
              total={measured}
            />
            <TrafficRanking
              title="Top Pages · Browser views"
              description="Consented views, including in-app navigation."
              rows={stats.topPages.map((p) => ({ label: p.path, count: p.views }))}
              total={stats.totalPageViews}
            />
          </div>
        </TabsContent>

        <TabsContent value="sources">
          <p className="text-sm text-muted-foreground mb-4">
            Direct / unknown means no referrer. Internal means a full load from queer.guide.
            Internal navigation counts page changes without a reload.
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <TrafficRanking
              title="Referring domains · Server views"
              description={sample + ' Based on referrers and in-app navigation.'}
              rows={server?.sources}
              total={measured}
            />
            <TrafficRanking
              title="Referring hosts · Browser views"
              description="Consented views. In-app navigation can repeat the original referrer."
              rows={stats.browserSources}
              total={stats.totalPageViews}
            />
          </div>
        </TabsContent>

        <TabsContent value="audience">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <TrafficRanking
              title="Top Countries · Server views"
              description="Share of all server views. Unlocated views appear in Geography."
              rows={stats.serverCountries
                ?.filter((c) => c.latitude != null && c.longitude != null)
                .slice(0, 5)
                .map((c) => ({ label: c.country, count: c.count }))}
              total={stats.serverPageLoads ?? 0}
            />
            {/* Countries Chart */}
            <Card>
              <CardHeader>
                <CardTitle>Top Countries</CardTitle>
                <CardDescription>Sessions by country</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={stats.topCountries.slice(0, 5)}>
                    <XAxis dataKey="country" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Sessions" fill="hsl(var(--primary))" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Daily Visitors</CardTitle>
                <CardDescription>
                  Estimated visitors per UTC day within selected range
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={stats.dailyData}>
                    <XAxis dataKey="date" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="visitors" fill="hsl(var(--primary))" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="geography">
          <div className="flex flex-wrap gap-2 my-4" role="group" aria-label="Geography source">
            <Button
              size="sm"
              variant={showServer ? 'default' : 'outline'}
              aria-pressed={showServer}
              disabled={!stats.serverCountries}
              onClick={() => setServerGeography(true)}
            >
              Server page views · {stats.serverPageLoads?.toLocaleString() ?? '—'}
            </Button>
            <Button
              size="sm"
              variant={showServer ? 'outline' : 'default'}
              aria-pressed={!showServer}
              onClick={() => setServerGeography(false)}
            >
              Browser sessions · {stats.totalSessions.toLocaleString()}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            {showServer
              ? 'Cloudflare estimates country for each page view, including visits without analytics cookies. Repeat views count separately.'
              : 'Sessions from visitors who opted into browser analytics.'}
          </p>
          <UmamiMap countryData={countries} loading={loading} unit={unit} />

          {/* Country Details Table */}
          <Card>
            <CardHeader>
              <CardTitle>Country Details</CardTitle>
              <CardDescription>
                All {unit} by country, including unknown locations.
                {showServer &&
                  countries.some((c) => c.country === 'Not collected') &&
                  ' “Not collected” covers views before country tracking started.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-4">
                {countries.length === 0 && <p>No {unit} for these filters.</p>}
                {countries.map((country, index) => (
                  <div
                    key={country.country}
                    className="flex items-center justify-between p-4 rounded-element bg-surface-container"
                  >
                    <div className="flex items-center gap-4">
                      <Badge variant="outline">{index + 1}</Badge>
                      <div>
                        <p className="font-medium">{country.country}</p>
                        <p className="text-xs text-muted-foreground">
                          {country.percentage === 0 ? '<1' : country.percentage}% of {unit}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">{country.count.toLocaleString()}</p>
                      <p className="text-xs text-muted-foreground">{unit}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="technology">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <TrafficRanking
              title="Browsers · Server views"
              description={sample + ' Browser family estimated from request headers.'}
              rows={server?.browsers}
              total={measured}
            />
            <TrafficRanking
              title="Devices · Server views"
              description="All recorded server views by device type."
              rows={server?.devices}
              total={stats.serverPageLoads ?? 0}
            />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Browsers */}
            <Card>
              <CardHeader>
                <CardTitle>Browsers</CardTitle>
                <CardDescription>Sessions by browser</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  {stats.topBrowsers.map((browser, index) => (
                    <div key={browser.browser} className="flex items-center justify-between">
                      <div className="flex items-center gap-2 flex-1">
                        <Badge variant="secondary">{index + 1}</Badge>
                        <span className="text-sm">{browser.browser}</span>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium">{browser.count}</p>
                        <p className="text-xs text-muted-foreground">{browser.percentage}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Devices */}
            <Card>
              <CardHeader>
                <CardTitle>Devices</CardTitle>
                <CardDescription>Sessions by device</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  {stats.topDevices.map((device, _index) => (
                    <div key={device.device} className="flex items-center justify-between">
                      <div className="flex items-center gap-2 flex-1">
                        <Smartphone size={16} className="text-muted-foreground" />
                        <span className="text-sm">{device.device}</span>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium">{device.count}</p>
                        <p className="text-xs text-muted-foreground">{device.percentage}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Screen Resolutions */}
            <Card>
              <CardHeader>
                <CardTitle>Screen Sizes</CardTitle>
                <CardDescription>Sessions by screen resolution</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  {stats.topScreens.map((screen, _index) => (
                    <div key={screen.screen} className="flex items-center justify-between">
                      <div className="flex items-center gap-2 flex-1">
                        <Monitor size={16} className="text-muted-foreground" />
                        <span className="text-sm font-mono">{screen.screen}</span>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium">{screen.count}</p>
                        <p className="text-xs text-muted-foreground">{screen.percentage}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="realtime">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Live Activity */}
            <Card>
              <CardHeader>
                <CardTitle>
                  <span
                    className="rounded-full inline-block"
                    style={{
                      width: 8,
                      height: 8,
                      backgroundColor: 'green',
                    }}
                  />
                  Live Activity
                </CardTitle>
                <CardDescription>Activity at last refresh</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  <div className="text-center">
                    <p className="text-4xl font-bold" style={{ color: 'green' }}>
                      {stats.liveVisitors}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Estimated visitors with page views in last 5 minutes
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between text-sm">
                      <span>Server views (last 5 minutes)</span>
                      <span className="font-medium">{server?.lastFive ?? '—'}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>Server views (last hour)</span>
                      <span className="font-medium">{server?.lastHour ?? '—'}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>Browser views (last hour)</span>
                      <span className="font-medium">{stats.lastHourViews ?? '—'}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>Sessions with views (last hour)</span>
                      <span className="font-medium">{stats.lastHourSessions ?? '—'}</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Recent browser activity */}
            <Card>
              <CardHeader>
                <CardTitle>
                  <Activity size={16} />
                  Recent browser activity
                </CardTitle>
                <CardDescription>Latest page views</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4 max-h-80 overflow-y-auto">
                  {stats.recentEvents.slice(0, 10).map((event) => (
                    <div key={event.event_id} className="flex items-center justify-between text-sm">
                      <div className="flex-1 min-w-0">
                        <p className="overflow-hidden text-ellipsis whitespace-nowrap font-mono">
                          {event.url_path}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {event.session?.browser} • {event.session?.country}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {new Date(event.created_at).toLocaleTimeString()}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};
