import { useState } from 'react';
import { toast } from 'sonner';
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
import {
  formatChf,
  useBoardMemberships,
  useDecideMembership,
  type BoardMembershipRow,
} from '@/hooks/useAssociationMembership';
import { ASSOCIATION_MEMBERSHIP_ENABLED } from '@/lib/featureFlags';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

/**
 * /admin/verein — the board's register of Verein Querverbindung (confidential,
 * Art. 13). Paid applicants are admitted by their payment (Art. 4 Abs. 2); the
 * board confirms fee waivers and may revoke a new admission within the window,
 * which refunds the fee (Art. 4 Abs. 3). The inbox only shows that something is
 * waiting, never who.
 */
export default function AdminVerein() {
  const { data, isLoading, error } = useBoardMemberships();
  const [now] = useState(() => Date.now());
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

  const rows = data ?? [];
  const isWaiver = (r: BoardMembershipRow) =>
    r.status === 'pending' && r.beitrag_modus === 'erlassen';
  const isRevocable = (r: BoardMembershipRow) =>
    (r.status === 'active' || r.status === 'lapsed') &&
    !!r.revocable_until &&
    Date.parse(r.revocable_until) > now;
  const refundOpen = (r: BoardMembershipRow) =>
    r.status === 'revoked' && r.has_subscription && !r.refunded_at;
  const waivers = rows.filter(isWaiver);
  const recent = rows.filter((r) => isRevocable(r) || refundOpen(r));
  const rest = rows.filter((r) => !isWaiver(r) && !isRevocable(r) && !refundOpen(r));

  return (
    <div className="flex flex-col gap-8">
      <AdminPageHeader
        title="Association members"
        subtitle="Confidential. Names are shown publicly only where the member consented."
      />
      {isLoading && <AdminCardSkeleton />}
      {error && <p role="alert">Could not load the register: {(error as Error).message}</p>}

      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">Fee waiver requests ({waivers.length})</h2>
        {waivers.length === 0 && <p className="text-muted-foreground">No waiver requests.</p>}
        {waivers.map((r) => (
          <Decision key={r.id} row={r} kind="waiver" />
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">New members, revocable ({recent.length})</h2>
        {recent.length === 0 && (
          <p className="text-muted-foreground">No admission inside the revocation window.</p>
        )}
        {recent.map((r) => (
          <Decision key={r.id} row={r} kind="revoke" />
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">Register ({rest.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-13">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-2">Name</th>
                <th className="p-2">Category</th>
                <th className="p-2">Status</th>
                <th className="p-2">Fee</th>
                <th className="p-2">Paid until</th>
                <th className="p-2">Admitted</th>
                <th className="p-2">Ends</th>
                <th className="p-2">Named</th>
              </tr>
            </thead>
            <tbody>
              {rest.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="p-2">
                    {r.display_name ?? r.email}
                    {r.organisation_name ? ' · ' : ''}
                    {r.organisation_name && <OrgName row={r} />}
                  </td>
                  <td className="p-2">{r.kategorie}</td>
                  <td className="p-2">
                    <Badge variant="outline">{r.status}</Badge>
                  </td>
                  <td className="p-2">
                    {r.beitrag_modus === 'erlassen' ? 'waived' : formatChf(r.jahresbeitrag_cents)}
                  </td>
                  <td className="p-2">{fmtDate(r.paid_through)}</td>
                  <td className="p-2">{fmtDate(r.admitted_at)}</td>
                  <td className="p-2">{fmtDate(r.ends_at)}</td>
                  <td className="p-2">{r.consent_public_name ? 'yes' : 'no'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Decision({ row, kind }: { row: BoardMembershipRow; kind: 'waiver' | 'revoke' }) {
  const decide = useDecideMembership();
  const [note, setNote] = useState('');
  const retry = row.status === 'revoked';

  const run = async (decision: 'confirm' | 'reject' | 'revoke') => {
    try {
      await decide.mutateAsync({ id: row.id, decision, note: note || undefined });
      toast.success(
        decision === 'confirm'
          ? 'Admitted'
          : decision === 'reject'
            ? 'Rejected'
            : 'Admission revoked',
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-container bg-card p-6">
      <div>
        <p className="font-bold">
          {row.display_name ?? row.email}
          {row.organisation_name ? ' · ' : ''}
          {row.organisation_name && <OrgName row={row} />}
        </p>
        <p className="text-13 text-muted-foreground">
          {row.email} · {row.kategorie} ·{' '}
          {kind === 'waiver'
            ? `waiver requested · applied ${fmtDate(row.applied_at)}`
            : retry
              ? `revoked ${fmtDate(row.revoked_at)} · refund not confirmed`
              : `${row.beitrag_modus === 'erlassen' ? 'fee waived' : formatChf(row.jahresbeitrag_cents)} · admitted ${fmtDate(row.admitted_at)} · revocable until ${fmtDate(row.revocable_until)}`}
        </p>
      </div>
      {!retry && (
        <div>
          <Label htmlFor={`note-${row.id}`}>Note (internal, no reason is required)</Label>
          <Input
            id={`note-${row.id}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1"
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {kind === 'waiver' ? (
          <>
            <Button onClick={() => run('confirm')} disabled={decide.isPending}>
              Admit, fee waived
            </Button>
            <Button variant="outline" onClick={() => run('reject')} disabled={decide.isPending}>
              Reject
            </Button>
          </>
        ) : retry ? (
          <Button variant="outline" onClick={() => run('revoke')} disabled={decide.isPending}>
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
                  {row.has_subscription
                    ? 'The membership ends now and every paid fee is refunded in full through Stripe. This cannot be undone.'
                    : 'The membership ends now. No fee was paid, so nothing is refunded.'}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => run('revoke')}>
                  Revoke and refund
                </AlertDialogAction>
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
