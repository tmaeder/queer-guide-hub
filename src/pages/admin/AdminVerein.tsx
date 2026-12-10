import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Download } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { AdminCardSkeleton } from '@/components/admin/primitives/AdminLoading';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { AdminStatTile } from '@/components/admin/primitives/AdminStatTile';
import {
  formatChf,
  useBoardMemberships,
  useDecideMembership,
  type BoardMembershipRow,
  type MembershipStatus,
} from '@/hooks/useAssociationMembership';
import { ASSOCIATION_MEMBERSHIP_ENABLED } from '@/lib/featureFlags';
import { cn } from '@/lib/utils';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');
const DAY = 86_400_000;

const STATUS_LABEL: Record<MembershipStatus, string> = {
  active: 'Member',
  lapsed: 'Payment failed',
  pending: 'Awaiting payment',
  cancelled: 'Ended',
  rejected: 'Rejected',
  revoked: 'Revoked',
};

type Filter = 'members' | 'lapsed' | 'pending' | 'ended' | 'all';
const FILTERS: { key: Filter; label: string; match: (s: MembershipStatus) => boolean }[] = [
  { key: 'members', label: 'Members', match: (s) => s === 'active' || s === 'lapsed' },
  { key: 'lapsed', label: 'Payment failed', match: (s) => s === 'lapsed' },
  { key: 'pending', label: 'Awaiting payment', match: (s) => s === 'pending' },
  {
    key: 'ended',
    label: 'Ended',
    match: (s) => s === 'cancelled' || s === 'revoked' || s === 'rejected',
  },
  { key: 'all', label: 'All', match: () => true },
];

/**
 * /admin/verein — the board's register of Verein Querverbindung (confidential,
 * Art. 13). The first paid fee admits (Art. 4 Abs. 2); the board may revoke a new
 * admission within the window, which refunds the fee (Art. 4 Abs. 3). The inbox
 * only shows that something is waiting, never who.
 */
export default function AdminVerein() {
  const { data, isLoading, error } = useBoardMemberships();
  const [now] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>('members');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => data ?? [], [data]);
  const isRevocable = (r: BoardMembershipRow) =>
    (r.status === 'active' || r.status === 'lapsed') &&
    !!r.revocable_until &&
    Date.parse(r.revocable_until) > now;
  const refundOpen = (r: BoardMembershipRow) =>
    r.status === 'revoked' && r.has_subscription && !r.refunded_at;

  const stats = useMemo(() => {
    const members = rows.filter((r) => r.status === 'active' || r.status === 'lapsed');
    return {
      active: members.filter((r) => r.kategorie === 'aktiv').length,
      supporting: members.filter((r) => r.kategorie === 'foerder').length,
      lapsed: rows.filter((r) => r.status === 'lapsed').length,
      income: members
        .filter((r) => r.status === 'active')
        .reduce((sum, r) => sum + r.jahresbeitrag_cents, 0),
    };
  }, [rows]);

  if (!ASSOCIATION_MEMBERSHIP_ENABLED) {
    // Keep the page heading in the off state: every admin route renders exactly
    // one <h1> (e2e/a11y-admin.spec.ts asserts it, with the flag off in CI).
    return (
      <div className="flex flex-col gap-8">
        <AdminPageHeader title="Association members" />
        <p className="text-muted-foreground">
          Association membership is switched off (VITE_ASSOCIATION_MEMBERSHIP).
        </p>
      </div>
    );
  }

  const recent = rows.filter((r) => isRevocable(r) || refundOpen(r));
  const activeFilter = FILTERS.find((f) => f.key === filter)!;
  const q = query.trim().toLowerCase();
  const register = rows.filter(
    (r) =>
      activeFilter.match(r.status) &&
      (!q ||
        [r.display_name, r.email, r.organisation_name].some((v) => v?.toLowerCase().includes(q))),
  );

  return (
    <div className="flex flex-col gap-8">
      <AdminPageHeader
        title="Association members"
        subtitle="Confidential register (statutes Art. 13). Names are shown publicly only where the member consented."
        actions={
          <Button
            variant="outline"
            onClick={() => downloadRegister(rows)}
            disabled={rows.length === 0}
          >
            <Download className="mr-2 size-4" aria-hidden="true" />
            Export register (CSV)
          </Button>
        }
      />
      {isLoading && <AdminCardSkeleton />}
      {error && <p role="alert">Could not load the register: {(error as Error).message}</p>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <AdminStatTile label="Active members (vote)" value={stats.active} />
        <AdminStatTile label="Supporting members" value={stats.supporting} />
        <AdminStatTile label="Payment failed" value={stats.lapsed} alert={stats.lapsed > 0} />
        <AdminStatTile label="Annual fees (current members)" value={formatChf(stats.income)} />
      </div>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-title font-bold">New members ({recent.length})</h2>
          <p className="text-13 text-muted-foreground">
            The board can revoke an admission within 30 days without giving reasons; the fee is
            refunded in full (Art. 4 Abs. 3).
          </p>
        </div>
        {recent.length === 0 ? (
          <AdminEmpty
            variant="inline"
            noun="admissions inside the revocation window"
            className="text-15"
          />
        ) : (
          recent.map((r) => <NewMember key={r.id} row={r} now={now} />)
        )}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">Register</h2>
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => {
            const n = rows.filter((r) => f.match(r.status)).length;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
                className={cn(
                  'rounded-badge border border-input px-2 py-1 text-13',
                  filter === f.key && 'border-foreground bg-foreground text-background',
                )}
              >
                {f.label} ({n})
              </button>
            );
          })}
          <Label htmlFor="verein-search" className="sr-only">
            Search the register
          </Label>
          <Input
            id="verein-search"
            type="search"
            placeholder="Search name, email, organisation"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="ml-auto h-9 max-w-xs"
          />
        </div>

        {register.length === 0 ? (
          <AdminEmpty
            noun="members"
            filtered={!!q || filter !== 'all'}
            onReset={() => {
              setQuery('');
              setFilter('all');
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-13">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="p-2">Name</th>
                  <th className="p-2">Category</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Fee</th>
                  <th className="p-2">Admitted</th>
                  <th className="p-2">Paid until</th>
                  <th className="p-2">Ends</th>
                  <th className="p-2">Named</th>
                </tr>
              </thead>
              <tbody>
                {register.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="p-2">
                      <span className="font-bold">{r.display_name ?? r.email}</span>
                      <span className="block text-muted-foreground">
                        {r.display_name ? r.email : null}
                        {r.organisation_name && (
                          <>
                            {r.display_name ? ' · ' : ''}
                            <OrgName row={r} />
                          </>
                        )}
                      </span>
                    </td>
                    <td className="p-2">{r.kategorie === 'aktiv' ? 'Active' : 'Supporting'}</td>
                    <td className="p-2">
                      <Badge
                        variant={r.status === 'lapsed' ? 'destructive' : 'outline'}
                        className="whitespace-nowrap"
                      >
                        {STATUS_LABEL[r.status]}
                      </Badge>
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {formatChf(r.jahresbeitrag_cents)}
                      {r.beitrag_modus === 'reduziert' ? ' (reduced)' : ''}
                    </td>
                    <td className="p-2 whitespace-nowrap">{fmtDate(r.admitted_at)}</td>
                    <td className="p-2 whitespace-nowrap">{fmtDate(r.paid_through)}</td>
                    <td className="p-2 whitespace-nowrap">{fmtDate(r.ends_at)}</td>
                    <td className="p-2">{r.consent_public_name ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function NewMember({ row, now }: { row: BoardMembershipRow; now: number }) {
  const decide = useDecideMembership();
  const [note, setNote] = useState('');
  const retry = row.status === 'revoked';
  const daysLeft = row.revocable_until
    ? Math.max(0, Math.ceil((Date.parse(row.revocable_until) - now) / DAY))
    : 0;

  const revoke = async () => {
    try {
      await decide.mutateAsync({ id: row.id, decision: 'revoke', note: note || undefined });
      toast.success(retry ? 'Refund confirmed' : 'Admission revoked and fee refunded');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-container bg-card p-6 md:flex-row md:items-start md:justify-between">
      <div className="flex flex-col gap-1">
        <p className="font-bold">
          {row.display_name ?? row.email}
          {row.organisation_name && (
            <>
              {' · '}
              <OrgName row={row} />
            </>
          )}
        </p>
        <p className="text-13 text-muted-foreground">
          {row.email} · {row.kategorie === 'aktiv' ? 'Active' : 'Supporting'} ·{' '}
          {formatChf(row.jahresbeitrag_cents)}
        </p>
        <p className="text-13">
          {retry ? (
            <span className="text-destructive">
              Revoked {fmtDate(row.revoked_at)} · refund not confirmed by Stripe
            </span>
          ) : (
            <>
              Admitted {fmtDate(row.admitted_at)} ·{' '}
              <span className="font-bold">
                {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left to revoke
              </span>{' '}
              (until {fmtDate(row.revocable_until)})
            </>
          )}
        </p>
      </div>

      <div className="flex flex-col gap-2 md:w-72">
        {!retry && (
          <>
            <Label htmlFor={`note-${row.id}`} className="text-13">
              Internal note (optional, no reason required)
            </Label>
            <Input id={`note-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}
        {retry ? (
          <Button variant="outline" onClick={revoke} disabled={decide.isPending}>
            Retry refund
          </Button>
        ) : (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={decide.isPending}>
                Revoke admission
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Revoke this admission?</AlertDialogTitle>
                <AlertDialogDescription>
                  The membership ends now and {formatChf(row.jahresbeitrag_cents)} is refunded in
                  full through Stripe. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={revoke}>Revoke and refund</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}

/** Organisation as typed, or a link when it points at an existing organisation record. */
function OrgName({ row }: { row: BoardMembershipRow }) {
  if (row.organization_slug) {
    return (
      <a href={`/organizations/${row.organization_slug}`} target="_blank" rel="noreferrer">
        {row.organisation_name}
      </a>
    );
  }
  return <>{row.organisation_name} (not linked)</>;
}

/** The member register as CSV, for the board and the general assembly. Never leaves the browser. */
function downloadRegister(rows: BoardMembershipRow[]) {
  const header = [
    'Name',
    'Email',
    'Category',
    'Status',
    'Annual fee CHF',
    'Organisation',
    'Named publicly',
    'Admitted',
    'Paid until',
    'Ends',
  ];
  const cell = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [
      r.display_name,
      r.email,
      r.kategorie === 'aktiv' ? 'Active' : 'Supporting',
      STATUS_LABEL[r.status],
      (r.jahresbeitrag_cents / 100).toFixed(2),
      r.organisation_name,
      r.consent_public_name ? 'yes' : 'no',
      r.admitted_at?.slice(0, 10) ?? '',
      r.paid_through?.slice(0, 10) ?? '',
      r.ends_at?.slice(0, 10) ?? '',
    ]
      .map(cell)
      .join(','),
  );
  const blob = new Blob(['﻿' + [header.map(cell).join(','), ...lines].join('\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `verein-querverbindung-register-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
