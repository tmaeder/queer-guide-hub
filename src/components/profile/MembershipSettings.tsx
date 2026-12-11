import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  formatChf,
  useMembershipPortal,
  useMyMembership,
  useResignMembership,
  useSetMembershipConsent,
  type MembershipStatus,
} from '@/hooks/useAssociationMembership';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : null);

/** Settings → Your account (/settings/data): the member's own view of their membership of Verein Querverbindung. */
export default function MembershipSettings() {
  const { t } = useTranslation();
  const { data: m, isLoading } = useMyMembership();
  const portal = useMembershipPortal();
  const resign = useResignMembership();
  const consent = useSetMembershipConsent();

  const statusLabel: Record<MembershipStatus, string> = {
    pending:
      m?.beitrag_modus === 'erlassen'
        ? t('membership.status.pendingWaiver', 'Fee waiver request with the board')
        : t('membership.status.pending', 'Waiting for your first payment'),
    active: t('membership.status.active', 'Member'),
    lapsed: t('membership.status.lapsed', 'Payment failed'),
    cancelled: t('membership.status.cancelled', 'Ended'),
    rejected: t('membership.status.rejected', 'Not admitted'),
    revoked: t('membership.status.revoked', 'Admission revoked, fee refunded'),
  };

  if (isLoading) return null;
  if (!m) {
    return (
      <p>
        {t('membership.none', 'You are not a member of Verein Querverbindung.')}{' '}
        <LocalizedLink to="/verein" className="font-bold">
          {t('membership.join', 'Join')}
        </LocalizedLink>
      </p>
    );
  }

  const canResign =
    ['pending', 'active', 'lapsed'].includes(m.status) && !(m.status !== 'pending' && m.ends_at);

  const openPortal = async () => {
    try {
      window.location.href = await portal.mutateAsync();
    } catch {
      toast.error(t('membership.error', 'Something went wrong. Please try again.'));
    }
  };

  const doResign = async () => {
    try {
      await resign.mutateAsync();
      toast.success(t('membership.resigned', 'Resignation recorded.'));
    } catch {
      toast.error(t('membership.error', 'Something went wrong. Please try again.'));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-15">
        <dt className="text-muted-foreground">{t('membership.statusLabel', 'Status')}</dt>
        <dd className="font-bold">{statusLabel[m.status]}</dd>
        <dt className="text-muted-foreground">{t('membership.category', 'Category')}</dt>
        <dd>
          {m.kategorie === 'aktiv'
            ? t('verein.aktiv', 'Active member')
            : t('verein.foerder', 'Supporting member')}
          {m.organisation_name ? ` · ${m.organisation_name}` : ''}
        </dd>
        <dt className="text-muted-foreground">{t('membership.fee', 'Annual fee')}</dt>
        <dd>
          {m.beitrag_modus === 'erlassen'
            ? t('membership.waived', 'Waived')
            : formatChf(m.jahresbeitrag_cents)}
        </dd>
        {m.paid_through && (
          <>
            <dt className="text-muted-foreground">{t('membership.paidThrough', 'Paid until')}</dt>
            <dd>{fmtDate(m.paid_through)}</dd>
          </>
        )}
        {m.ends_at && m.status !== 'cancelled' && (
          <>
            <dt className="text-muted-foreground">{t('membership.endsAt', 'Ends on')}</dt>
            <dd>{fmtDate(m.ends_at)}</dd>
          </>
        )}
      </dl>

      {['pending', 'active', 'lapsed'].includes(m.status) && (
        <label className="flex items-start gap-2">
          <Checkbox
            checked={m.consent_public_name}
            disabled={consent.isPending}
            onCheckedChange={(v) => consent.mutate({ id: m.id, consent: v === true })}
          />
          <span>
            {t('verein.consent', 'The association may name me as a member.')}
            <span className="block text-13 text-muted-foreground">
              {t('verein.consentHint', 'Optional. Without it your membership stays confidential.')}
            </span>
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-4">
        {m.stripe_customer_id && (
          <Button variant="outline" onClick={openPortal} disabled={portal.isPending}>
            {t('membership.invoices', 'Invoices and payment method')}
          </Button>
        )}
        {(m.status === 'cancelled' || m.status === 'rejected') && (
          <Button asChild variant="outline">
            <LocalizedLink to="/verein">{t('membership.reapply', 'Apply again')}</LocalizedLink>
          </Button>
        )}
        {canResign && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline">
                {m.status === 'pending'
                  ? t('membership.withdraw', 'Withdraw application')
                  : t('membership.resign', 'Resign')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {m.status === 'pending'
                    ? t('membership.withdrawTitle', 'Withdraw your application?')
                    : t('membership.resignTitle', 'Resign from the association?')}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {m.status === 'pending'
                    ? t(
                        'membership.withdrawText',
                        'Your application ends now and no further payment is taken.',
                      )
                    : t(
                        'membership.resignText',
                        'Your membership ends at the end of the fiscal year. No further fee is charged after that.',
                      )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={doResign}>
                  {t('membership.confirm', 'Confirm')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}
