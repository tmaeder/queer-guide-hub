import { useQuery } from '@tanstack/react-query';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { listFrom, countRows } from '@/hooks/usePageFetchers';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Shield, AlertTriangle, Activity, Users } from '@/components/icons';
import { AdminCardSkeleton } from '@/components/admin/primitives/AdminLoading';
import { formatDistanceToNow } from 'date-fns';
import { StructuredValueView } from '@/components/cms/fields/structured/StructuredValueView';

interface SecurityEvent {
  id: string;
  user_id: string | null;
  event_type: string;
  details: Record<string, unknown>;
  created_at: string;
}

export function SecurityMonitoringDashboard() {
  const {
    data: recentEvents = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['security-events'],
    queryFn: () =>
      listFrom<SecurityEvent>('security_events', '*', { col: 'created_at', ascending: false }, 50),
    refetchInterval: 30000,
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () =>
      listFrom<unknown>(
        'user_role_audit_log',
        // The table's columns are action_type / role_changed; aliased to the names
        // the render below uses. Selecting `action` was a 42703 on every load.
        'id, admin_user_id, target_user_id, action:action_type, role_name:role_changed, timestamp',
        { col: 'timestamp', ascending: false },
        20,
      ),
  });

  const { data: systemStats } = useQuery({
    queryKey: ['system-stats'],
    queryFn: async () => {
      const [totalFailedLogins, totalCaptchaVerifications, totalAccessLogs] = await Promise.all([
        countRows('failed_login_attempts'),
        countRows('captcha_verifications'),
        countRows('access_logs'),
      ]);
      return { totalFailedLogins, totalCaptchaVerifications, totalAccessLogs };
    },
  });

  const { data: recentFailedLogins = [] } = useQuery({
    queryKey: ['recent-failed-logins'],
    queryFn: () =>
      listFrom<unknown>('failed_login_attempts', '*', { col: 'created_at', ascending: false }, 10),
  });

  const getSeverityColor = (severity: string): 'destructive' | 'secondary' | 'default' => {
    switch (severity) {
      case 'high':
        return 'destructive';
      case 'medium':
        return 'secondary';
      case 'low':
      case 'info':
      default:
        return 'default';
    }
  };

  const getEventIcon = (eventType: string) => {
    if (eventType.includes('ROLE') || eventType.includes('ESCALATION')) {
      return <Users size={16} />;
    }
    if (eventType.includes('RATE_LIMIT') || eventType.includes('XSS')) {
      return <AlertTriangle size={16} />;
    }
    return <Activity size={16} />;
  };

  const populatedPanels = [recentEvents, auditLogs, recentFailedLogins].filter(
    (rows) => rows.length,
  ).length;
  const mixed = populatedPanels === 1 || populatedPanels === 2;
  const panelWidth = (rows: number) =>
    mixed && Boolean(rows) === (populatedPanels === 1) ? 'md:col-span-2' : undefined;

  const criticalEvents = recentEvents.filter(
    (e) =>
      (e.details as { severity?: string })?.severity === 'high' ||
      e.event_type.includes('XSS') ||
      e.event_type.includes('ESCALATION'),
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Was <h2 className="text-2xl font-bold"> — an h2 as the page title, so
        the route had no h1, plus an arbitrary size off the scale. Same defect
        as ContentListPanel's h5, EmailTemplates' h4 and AuditLog's <p>. */}
      <AdminArchetypeHeader
        className="mb-0"
        title={
          <span className="flex items-center gap-2">
            <Shield size={24} aria-hidden />
            Security Monitoring
          </span>
        }
      />

      {isLoading ? (
        <div className="flex flex-col gap-6" aria-busy="true">
          <AdminCardSkeleton />
          <AdminCardSkeleton />
        </div>
      ) : isError ? (
        <Alert variant="destructive">
          <AlertDescription>
            Security events could not be loaded. Please try again.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {criticalEvents.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle size={16} />
              <AlertDescription>
                {criticalEvents.length} critical security event(s) detected. Review immediately.
              </AlertDescription>
            </Alert>
          )}

          {/* System Statistics Overview */}
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <div className="flex items-center gap-4">
                <div className="p-2 bg-muted rounded-element">
                  <Activity size={16} />
                </div>
                <div>
                  <p className="text-sm font-medium">Total Security Events</p>
                  <p className="text-headline font-bold">{recentEvents.length}</p>
                  <p className="text-xs text-muted-foreground">Last 50 events</p>
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-center gap-4">
                <div
                  className="p-2 rounded-element"
                  style={{ backgroundColor: 'hsl(var(--destructive) / 0.1)' }}
                >
                  <AlertTriangle size={16} style={{ color: 'hsl(var(--destructive))' }} />
                </div>
                <div>
                  <p className="text-sm font-medium">Failed Login Attempts</p>
                  <p className="text-headline font-bold">{systemStats?.totalFailedLogins || 0}</p>
                  <p className="text-xs text-muted-foreground">Total recorded</p>
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-center gap-4">
                <div
                  className="p-2 rounded-element"
                  style={{ backgroundColor: 'hsl(var(--success) / 0.1)' }}
                >
                  <Shield size={16} style={{ color: 'hsl(var(--success))' }} />
                </div>
                <div>
                  <p className="text-sm font-medium">CAPTCHA Verifications</p>
                  <p className="text-headline font-bold">
                    {systemStats?.totalCaptchaVerifications || 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Total completed</p>
                </div>
              </div>
            </Card>
          </div>

          <div
            className={`grid items-start gap-6 ${mixed ? 'md:grid-flow-dense md:grid-cols-2' : 'md:grid-cols-3'}`}
          >
            <Card className={panelWidth(recentEvents.length)}>
              <CardHeader>
                <CardTitle>Recent Security Events</CardTitle>
                <CardDescription>Latest security events and system alerts</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4 max-h-96 overflow-y-auto">
                  {recentEvents.slice(0, 10).map((event) => {
                    const det = event.details as { severity?: string } | undefined;
                    return (
                      <div
                        key={event.id}
                        className="flex items-start gap-4 p-4 rounded-element bg-muted"
                      >
                        <div className="mt-1">{getEventIcon(event.event_type)}</div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1 break-words">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-sm">
                              {event.event_type.replace(/_/g, ' ')}
                            </span>
                            <Badge variant={getSeverityColor(det?.severity || 'info')}>
                              {det?.severity || 'info'}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4">
                            <p className="text-xs text-muted-foreground">
                              {formatDistanceToNow(new Date(event.created_at), { addSuffix: true })}
                            </p>
                            {event.details && Object.keys(event.details).length > 0 && (
                              <details className="min-w-0 text-xs open:w-full">
                                <summary className="cursor-pointer text-muted-foreground">
                                  View details
                                </summary>
                                <div className="mt-1 bg-muted p-2 rounded-element overflow-x-auto">
                                  <StructuredValueView value={event.details} className="text-xs" />
                                </div>
                              </details>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {recentEvents.length === 0 && (
                    <p className="text-muted-foreground text-center py-4">
                      No recent security events
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className={panelWidth(auditLogs.length)}>
              <CardHeader>
                <CardTitle>Role Management Audit</CardTitle>
                <CardDescription>Recent role assignments and changes</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4 max-h-96 overflow-y-auto">
                  {auditLogs.map((log: Record<string, unknown>) => (
                    <div
                      key={log.id as string}
                      className="flex items-start gap-4 p-4 rounded-element bg-muted"
                    >
                      <Users size={16} className="mt-1" />
                      <div className="flex min-w-0 flex-1 flex-col gap-1 break-words">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-sm">
                            Role {log.action as string}: {log.role_name as string}
                          </span>
                          <Badge variant="outline">{log.action as string}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Admin: {(log.admin_user_id as string)?.slice(0, 8)}... → Target:{' '}
                          {(log.target_user_id as string)?.slice(0, 8)}...
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDistanceToNow(new Date(log.timestamp as string), {
                            addSuffix: true,
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                  {auditLogs.length === 0 && (
                    <p className="text-muted-foreground text-center py-4">No recent role changes</p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className={panelWidth(recentFailedLogins.length)}>
              <CardHeader>
                <CardTitle>Failed Login Attempts</CardTitle>
                <CardDescription>Recent failed authentication attempts</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4 max-h-96 overflow-y-auto">
                  {recentFailedLogins.map((attempt: Record<string, unknown>) => (
                    <div
                      key={attempt.id as string}
                      className="flex items-start gap-4 p-4 rounded-element bg-muted"
                    >
                      <AlertTriangle
                        size={16}
                        style={{ color: 'hsl(var(--destructive))' }}
                        className="mt-1"
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-1 break-words">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-sm">
                            {(attempt.attempt_type as string).toUpperCase()} Failed
                          </span>
                          <Badge variant="destructive">Failed</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          IP: {attempt.ip_address as string}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDistanceToNow(new Date(attempt.created_at as string), {
                            addSuffix: true,
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                  {recentFailedLogins.length === 0 && (
                    <p className="text-muted-foreground text-center py-4">
                      No recent failed login attempts
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
