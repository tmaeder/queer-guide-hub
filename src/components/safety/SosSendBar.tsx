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
import { SOS_PILL, SOS_PILL_ALARM } from '@/components/safety/sosPill';
import { useSOS } from '@/hooks/useSOS';
import { useSosAudience } from '@/hooks/useSosAudience';
import { cn } from '@/lib/utils';

/**
 * The compact SOS button in the Hub menu's status row, two taps from any page. It
 * always asks before sending. Who it alerts is in its accessible name and in the
 * confirmation. Members without friends do not see it: nobody could be alerted.
 */
export function SosSendBar({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const { friendIds, recipientIds, confirmText, hasLoaded, loaded, error, refetch } =
    useSosAudience();
  const { sendSOS, canSend, loading, cooldownSeconds } = useSOS(recipientIds);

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
        className={cn(SOS_PILL, SOS_PILL_ALARM)}
      >
        <RefreshCw size={16} aria-hidden />
        {short}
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
        className={cn(SOS_PILL, 'bg-muted text-foreground')}
      >
        <Siren size={16} aria-hidden />
        {short}
      </LocalizedLink>
    );
  }

  const wait = `${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, '0')}`;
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
          className={cn(SOS_PILL, SOS_PILL_ALARM)}
        >
          <Siren size={16} aria-hidden />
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
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={sendSOS}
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
