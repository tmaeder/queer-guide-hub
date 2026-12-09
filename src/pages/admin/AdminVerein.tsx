import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
 * /admin/verein — the board's member register (confidential, Art. 13 of the
 * statutes). Admission decisions are made here; the inbox only shows that an
 * application is waiting, never who sent it.
 */
export default function AdminVerein() {
  const { data, isLoading, error } = useBoardMemberships();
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

  const pending = (data ?? []).filter((r) => r.status === 'pending' && !r.approved_at);
  const rest = (data ?? []).filter((r) => !(r.status === 'pending' && !r.approved_at));

  return (
    <div className="flex flex-col gap-8">
      <AdminPageHeader
        title="Association members"
        subtitle="Confidential. Names are shown publicly only where the member consented."
      />
      {isLoading && <AdminCardSkeleton />}
      {error && <p role="alert">Could not load the register: {(error as Error).message}</p>}

      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">Applications ({pending.length})</h2>
        {pending.length === 0 && <p className="text-muted-foreground">No applications waiting.</p>}
        {pending.map((r) => (
          <Application key={r.id} row={r} />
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
                <th className="p-2">Ends</th>
                <th className="p-2">Named</th>
              </tr>
            </thead>
            <tbody>
              {rest.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="p-2">
                    {r.display_name ?? r.email}
                    {r.organisation_name ? ` (${r.organisation_name})` : ''}
                  </td>
                  <td className="p-2">{r.kategorie}</td>
                  <td className="p-2">
                    <Badge variant="outline">{r.status}</Badge>
                  </td>
                  <td className="p-2">
                    {r.beitrag_modus === 'erlassen' ? 'waived' : formatChf(r.jahresbeitrag_cents)}
                  </td>
                  <td className="p-2">{fmtDate(r.paid_through)}</td>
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

function Application({ row }: { row: BoardMembershipRow }) {
  const decide = useDecideMembership();
  const [note, setNote] = useState('');
  // Captured once per mount; paid status does not need to tick while the page is open.
  const [now] = useState(() => Date.now());
  const paid = !!row.paid_through && Date.parse(row.paid_through) > now;

  const run = async (decision: 'approve' | 'reject', waive = false) => {
    try {
      await decide.mutateAsync({
        id: row.id,
        decision,
        note: note || undefined,
        beitrag_modus: waive ? 'erlassen' : undefined,
      });
      toast.success(decision === 'approve' ? 'Admitted' : 'Rejected');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-container bg-card p-6">
      <div>
        <p className="font-bold">
          {row.display_name ?? row.email}
          {row.organisation_name ? ` · ${row.organisation_name}` : ''}
        </p>
        <p className="text-13 text-muted-foreground">
          {row.email} · {row.kategorie} · {row.beitrag_modus} ·{' '}
          {row.beitrag_modus === 'erlassen'
            ? 'waiver requested'
            : `${formatChf(row.jahresbeitrag_cents)} ${paid ? 'paid' : 'not paid yet'}`}{' '}
          · applied {fmtDate(row.applied_at)}
        </p>
      </div>
      <div>
        <Label htmlFor={`note-${row.id}`}>Note (internal)</Label>
        <Input
          id={`note-${row.id}`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {row.beitrag_modus === 'erlassen' ? (
          <Button onClick={() => run('approve', true)} disabled={decide.isPending}>
            Admit, fee waived
          </Button>
        ) : (
          <Button onClick={() => run('approve')} disabled={decide.isPending}>
            {paid ? 'Admit' : 'Admit once paid'}
          </Button>
        )}
        <Button variant="outline" onClick={() => run('reject')} disabled={decide.isPending}>
          Reject
        </Button>
      </div>
      {row.has_subscription && (
        <p className="text-13 text-muted-foreground">
          Rejecting cancels the subscription. Refund the paid fee in the Stripe Dashboard.
        </p>
      )}
    </div>
  );
}
