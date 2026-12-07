import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { AdminStatTile } from '@/components/admin/primitives/AdminStatTile';
import { RiskFlagList } from '@/components/admin/trust/RiskFlagList';
import { TrustConfigEditor } from '@/components/admin/trust/TrustConfigEditor';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import {
  RISK_REASON_LABELS,
  AUTHENTICITY_LEVEL_LABELS,
  falsePositiveRate,
  uncomputedMembers,
  useAuthenticityDistribution,
  useTrustConfigAudit,
  useTrustOverview,
  type RiskFlagStatus,
  type RiskReason,
} from '@/hooks/useTrustAdmin';

function Overview() {
  const { data, isLoading, error } = useTrustOverview();
  if (isLoading) return <AdminTextSkeleton />;
  if (error || !data) {
    return (
      <p className="m-0 text-13 text-destructive">
        Could not load overview{error ? `: ${(error as Error).message}` : ''}
      </p>
    );
  }
  const fp = falsePositiveRate(data);
  const reasons = Object.entries(data.by_reason).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <AdminStatTile label={`Open flags · ${data.open_users} users`} value={data.open} />
        <AdminStatTile label="New 24h / 7d" value={`${data.new_24h} / ${data.new_7d}`} />
        <AdminStatTile
          label="Confirmed / dismissed, 90d"
          value={`${data.confirmed_90d} / ${data.dismissed_90d}`}
        />
        {/* Null over zero decisions: 0% there would read as a perfect detector. */}
        <AdminStatTile
          label="Dismissed share of decided, 90d"
          value={fp == null ? '—' : `${Math.round(fp * 100)}%`}
        />
      </div>
      {data.open_expired > 0 && (
        <p className="m-0 text-13 text-muted-foreground">
          {data.open_expired} open flag(s) have passed their expiry date and no longer count.
        </p>
      )}
      {reasons.length > 0 && (
        <p className="m-0 text-13 text-muted-foreground">
          Open by reason:{' '}
          {reasons.map(([r, n]) => `${RISK_REASON_LABELS[r as RiskReason] ?? r} ${n}`).join(' · ')}
        </p>
      )}
    </div>
  );
}

function AuthenticityOverview() {
  const { data, isLoading, error } = useAuthenticityDistribution();
  if (isLoading) return <AdminTextSkeleton />;
  if (error || !data) {
    return (
      <p className="m-0 text-13 text-destructive">
        Could not load levels{error ? `: ${(error as Error).message}` : ''}
      </p>
    );
  }
  const pending = uncomputedMembers(data);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((l) => (
          <AdminStatTile
            key={l}
            label={`Level ${l} · ${AUTHENTICITY_LEVEL_LABELS[l]}`}
            value={data.levels[String(l)] ?? 0}
          />
        ))}
      </div>
      <p className="m-0 text-13 text-muted-foreground">
        {data.vouches} vouches · {data.manual} manual overrides · {data.frozen} frozen ·{' '}
        {data.would_freeze} would freeze in dry run · {data.liability_locks} vouchers locked
        {pending > 0 ? ` · ${pending} members not computed yet (hourly batch)` : ''}
      </p>
    </div>
  );
}

function AuditLog() {
  const { data, isLoading, error } = useTrustConfigAudit(50);
  if (isLoading) return <AdminTextSkeleton />;
  if (error) return <p className="m-0 text-13 text-destructive">{(error as Error).message}</p>;
  if (!data || data.length === 0) {
    return <AdminEmpty noun="rule changes" variant="inline" />;
  }
  return (
    <ul className="m-0 list-none p-0">
      {data.map((a) => (
        <li key={a.id} className="border-b border-border py-2 text-13 last:border-b-0">
          <span className="font-bold">{a.key}</span>{' '}
          {a.old_mode != null || a.new_mode != null
            ? `${a.old_mode} → ${a.new_mode}`
            : `${a.old_num} → ${a.new_num}`}
          <span className="text-2xs text-muted-foreground">
            {' '}
            · {new Date(a.changed_at).toLocaleString()}
            {a.reason ? ` · ${a.reason}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

const STATUS_FILTERS: { value: RiskFlagStatus | 'all'; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'all', label: 'All' },
];

/**
 * /admin/trust — rules and suspicion for member authenticity.
 *
 * Phase 0 of the trust plan: the thresholds the later scoring jobs will read,
 * and the flags admins set by hand. Nothing here restricts a member yet; every
 * switch is seeded off.
 */
export default function AdminTrust() {
  const { isAdmin } = useAdminRoles();
  const [status, setStatus] = useState<RiskFlagStatus | 'all'>('open');

  return (
    <div className="flex flex-col gap-6">
      <AdminArchetypeHeader className="mb-0" title="Trust & safety" />

      <Overview />
      <AuthenticityOverview />

      <Tabs defaultValue="flags">
        <TabsList>
          <TabsTrigger value="flags">Suspicious accounts</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
          <TabsTrigger value="log">Change log</TabsTrigger>
        </TabsList>

        <TabsContent value="flags">
          <Card>
            <CardHeader>
              <CardTitle className="text-title">Flags</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
                {STATUS_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    className={`rounded-badge border px-2 py-1 text-xs2 ${
                      status === f.value
                        ? 'border-foreground bg-foreground text-background'
                        : 'border-border'
                    }`}
                    aria-pressed={status === f.value}
                    onClick={() => setStatus(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <p className="m-0 text-2xs text-muted-foreground">
                To flag someone, open the user in Users &amp; roles → Moderation.
              </p>
              <RiskFlagList
                status={status === 'all' ? null : status}
                emptyText="No flags with this status."
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rules">
          {!isAdmin && (
            <p className="mb-4 text-13 text-muted-foreground">Only admins can change rules.</p>
          )}
          <TrustConfigEditor canEdit={isAdmin} />
        </TabsContent>

        <TabsContent value="log">
          <Card>
            <CardContent className="py-4">
              <AuditLog />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
