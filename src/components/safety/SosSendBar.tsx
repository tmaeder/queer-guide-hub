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
import { useAuth } from '@/hooks/useAuth';
import { useFriendProfiles } from '@/hooks/useFriendProfiles';
import { useSOS } from '@/hooks/useSOS';
import { useSosContacts } from '@/hooks/useSosContacts';
import { useUserRelationships } from '@/hooks/useUserRelationships';
import { cn } from '@/lib/utils';

const PILL =
  'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-element px-4 text-15 font-bold tabular-nums no-underline';
const ALARM = 'bg-destructive text-destructive-foreground disabled:opacity-60';

/**
 * The compact SOS button in the Hub menu's status row, two taps from any page. It
 * always asks before sending. Who it alerts is in its accessible name and in the
 * confirmation. Members without friends do not see it: nobody could be alerted.
 */
export function SosSendBar({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { getFriends, hasLoaded, error, refetch } = useUserRelationships();
  const { reaches, loaded } = useSosContacts();

  const friendIds = getFriends().map((f) =>
    f.user_id === user?.id ? f.target_user_id : f.user_id,
  );
  // Until the choice is known everyone counts, so the button stays usable: the
  // server picks the recipients, and a failed load must not block an SOS.
  const recipientIds = friendIds.filter(reaches);
  const everyone = recipientIds.length === friendIds.length;
  const { sendSOS, canSend, loading, cooldownSeconds } = useSOS(recipientIds);
  const profiles = useFriendProfiles(recipientIds, !everyone);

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
        className={cn(PILL, ALARM)}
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
        className={cn(PILL, 'bg-muted text-foreground')}
      >
        <Siren size={16} aria-hidden />
        {short}
      </LocalizedLink>
    );
  }

  const names = recipientIds
    .map(
      (id) =>
        profiles.find((p) => p.user_id === id)?.display_name || t('common.unknown', 'Unknown'),
    )
    .join(', ');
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
          className={cn(PILL, ALARM)}
        >
          <Siren size={16} aria-hidden />
          {cooldownSeconds > 0 ? wait : short}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('sos.confirmTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {!everyone
              ? t('sos.contacts.confirmChosen', {
                  names,
                  defaultValue:
                    'This alerts {{names}} right away. Your location is shared if available.',
                })
              : t('sos.confirmBody', { count: friendIds.length })}
          </AlertDialogDescription>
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
