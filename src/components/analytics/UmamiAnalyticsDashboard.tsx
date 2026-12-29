import { useWebsiteStats } from './useWebsiteStats';
import { useState } from 'react';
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
  Filter,
  Download,
} from '@/components/icons';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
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

export const UmamiAnalyticsDashboard = () => {
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d'>('7d');
  const [deviceFilter, setDeviceFilter] = useState<'all' | 'desktop' | 'mobile' | 'tablet'>('all');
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
    const report = { dateRange, deviceFilter, ...stats };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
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

  if (isError || !stats) {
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

  const showServer = serverGeography && stats.serverCountries != null;
  const countries = showServer ? (stats.serverCountries ?? []) : stats.topCountries;
  const unit = showServer ? 'page loads' : 'sessions';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-4 items-center justify-between">
        <div>
          <h2 className="font-semibold">Website traffic excluding admin pages</h2>
          <p className="text-sm text-muted-foreground">
            Server counts include visits without analytics consent. Browser views include in-app
            navigation. Geography lets you switch between server loads and consented sessions.
          </p>
          <p className="text-xs text-muted-foreground">
            {new Date(stats.windowStart).toISOString().slice(0, 16).replace('T', ' ')} –{' '}
            {new Date(stats.windowEnd).toISOString().slice(0, 16).replace('T', ' ')} UTC
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">
            <span
              className="rounded-full"
              style={{
                width: 8,
                height: 8,
                backgroundColor: 'green',
              }}
            />
            {stats.liveVisitors} in last 5 min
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

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle>
            <Filter size={16} />
            Filters & Controls
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="umami-date-range" className="text-sm font-medium">
                Date Range:
              </label>
              <Select
                value={dateRange}
                onValueChange={(value: '7d' | '30d' | '90d') => setDateRange(value)}
              >
                <SelectTrigger id="umami-date-range">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7d">Last 7 days</SelectItem>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                  <SelectItem value="90d">Last 90 days</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="umami-device" className="text-sm font-medium">
                Device:
              </label>
              <Select
                value={deviceFilter}
                onValueChange={(value: 'all' | 'desktop' | 'mobile' | 'tablet') =>
                  setDeviceFilter(value)
                }
              >
                <SelectTrigger id="umami-device">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Devices</SelectItem>
                  <SelectItem value="desktop">Desktop</SelectItem>
                  <SelectItem value="mobile">Mobile</SelectItem>
                  <SelectItem value="tablet">Tablet</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <span id="umami-autorefresh-label" className="text-sm font-medium">
                Auto Refresh:
              </span>
              <Button
                variant={autoRefresh ? 'default' : 'outline'}
                size="sm"
                aria-labelledby="umami-autorefresh-label"
                aria-pressed={autoRefresh}
                onClick={() => setAutoRefresh(!autoRefresh)}
              >
                {autoRefresh ? 'ON' : 'OFF'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Server page loads</CardTitle>
            <Monitor size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {stats.serverStartedAt ? (stats.serverPageLoads?.toLocaleString() ?? '—') : '—'}
            </p>
            <p className="text-xs text-muted-foreground">
              Full page requests. Known bots and tests excluded.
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
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="pages">Pages</TabsTrigger>
          <TabsTrigger value="audience">Audience</TabsTrigger>
          <TabsTrigger value="geography">Geography</TabsTrigger>
          <TabsTrigger value="technology">Technology</TabsTrigger>
          <TabsTrigger value="realtime">Real-time</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          {/* Traffic Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Traffic Overview</CardTitle>
              <CardDescription>
                Page views and sessions by UTC day. First and last days are partial.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={400}>
                <AreaChart data={stats.dailyData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
                  <YAxis />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="views"
                    stroke="hsl(var(--primary))"
                    fill="hsl(var(--primary))"
                    fillOpacity={0.6}
                  />
                  <Area
                    type="monotone"
                    dataKey="sessions"
                    stroke="hsl(var(--secondary))"
                    fill="hsl(var(--secondary))"
                    fillOpacity={0.6}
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
                <BarChart data={stats.hourlyData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="hour" />
                  <YAxis />
                  <Tooltip />
                  <Bar
                    dataKey="views"
                    fill="hsl(var(--primary))"
                    animationDuration={durationMs.reveal}
                    animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pages">
          <Card>
            <CardHeader>
              <CardTitle>Top Pages</CardTitle>
              <CardDescription>Most visited pages with performance metrics</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-4">
                {stats.topPages.map((page, index) => (
                  <div key={page.path} className="flex items-center justify-between">
                    <div className="flex items-center gap-4 flex-1">
                      <Badge variant="secondary">{index + 1}</Badge>
                      <div className="flex-1">
                        <p className="font-mono text-sm font-medium">{page.path}</p>
                        <Progress value={page.percentage} />
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium">{page.views.toLocaleString()} views</p>
                      <p className="text-xs text-muted-foreground">{page.percentage}%</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audience">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
              Server page loads · {stats.serverPageLoads?.toLocaleString() ?? '—'}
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
              ? 'Cloudflare estimates country for each full page load, including visits without analytics cookies. Repeat loads count separately.'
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
                  ' “Not collected” covers loads before country tracking started.'}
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
                      <span>Page views (last hour)</span>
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

            {/* Recent Activity */}
            <Card>
              <CardHeader>
                <CardTitle>
                  <Activity size={16} />
                  Recent Activity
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
