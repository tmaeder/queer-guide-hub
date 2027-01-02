import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { RefreshCw, Siren } from '@/components/icons';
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
import { SOS_ROUND, SOS_ROUND_ALARM } from '@/components/safety/sosRound';
import { useSOS } from '@/hooks/useSOS';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useSosAudience } from '@/hooks/useSosAudience';
import { useOpenSos } from '@/hooks/useSosStatus';
import { cn } from '@/lib/utils';

/**
 * The round SOS button in the Hub menu's status row, two taps from any page. It
 * always asks before sending. Who it alerts is in its accessible name and in the
 * confirmation. After sending, it opens the page of that SOS, and leads back there
 * during the wait. Members without friends do not see it: nobody could be alerted.
 */
export function SosSendBar({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const { friendIds, recipientIds, confirmText, hasLoaded, loaded, error, refetch } =
    useSosAudience();
  const { sendSOS, canSend, loading, cooldownSeconds } = useSOS(recipientIds);

  const openId = useOpenSos();
  const navigate = useLocalizedNavigate();
  const openLabel = t('sos.status.openMine', 'View your open SOS');

  const title = t('sos.sendTitle', 'Send SOS');
  const short = t('sos.button', 'SOS');

  if (error) {
    const loadError = `${t('pages.friends.loadError', 'Could not load your friends.')} ${t('common.tryAgain', 'Try again')}`;
    return (
      <button
        type="button"
        onClick={() => void refetch()}
        aria-label={`${title}. ${loadError}`}
        title={loadError}
        className={cn(SOS_ROUND, SOS_ROUND_ALARM)}
      >
        <RefreshCw size={20} aria-hidden />
      </button>
    );
  }
  if (hasLoaded && friendIds.length === 0) return null;
  if (hasLoaded && recipientIds.length === 0) {
    const nobody = t(
      'sos.contacts.nobody',
      'Nobody is chosen, so an SOS would reach no one. Choose at least one person.',
    );
    return (
      <LocalizedLink
        to="/hub/friends?tab=sos"
        onClick={onNavigate}
        aria-label={`${title}. ${nobody}`}
        title={nobody}
        className={cn(SOS_ROUND, 'bg-muted text-foreground')}
      >
        {short}
      </LocalizedLink>
    );
  }

  const wait = `${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, '0')}`;
  if (openId && cooldownSeconds > 0) {
    return (
      <LocalizedLink
        to={`/sos/${openId}`}
        onClick={onNavigate}
        aria-label={`${openLabel}, ${wait}`}
        title={openLabel}
        className={cn(SOS_ROUND, SOS_ROUND_ALARM)}
      >
        {wait}
      </LocalizedLink>
    );
  }

  const sendAndOpen = async () => {
    const id = await sendSOS();
    if (!id) return;
    onNavigate();
    navigate(`/sos/${id}`);
  };

  let detail = '';
  if (loading) detail = t('sos.sending');
  else if (cooldownSeconds > 0) detail = wait;
  else if (hasLoaded && loaded)
    detail = t('sos.reaches', {
      count: recipientIds.length,
      defaultValue_one: 'Alerts {{count}} person',
      defaultValue: 'Alerts {{count}} people',
    });

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          type="button"
          disabled={!canSend}
          aria-label={detail ? `${title}, ${detail}` : title}
          className={cn(SOS_ROUND, SOS_ROUND_ALARM)}
        >
          {cooldownSeconds > 0 ? wait : short}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('sos.confirmTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{confirmText}</AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-sm">
          {t(
            'sos.notEmergency',
            'SOS does not call the police or an ambulance. In immediate danger, call the emergency number first.',
          )}{' '}
          <LocalizedLink to="/sos" onClick={onNavigate} className="underline">
            {t('sos.howItWorks', 'How SOS works')}
          </LocalizedLink>
        </p>
        {openId && (
          <LocalizedLink
            to={`/sos/${openId}`}
            onClick={onNavigate}
            className="self-start text-sm font-bold underline"
          >
            {openLabel}
          </LocalizedLink>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => void sendAndOpen()}
            className="bg-destructive text-destructive-foreground"
          >
            <Siren size={16} className="mr-1.5" />
            {t('sos.send')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
