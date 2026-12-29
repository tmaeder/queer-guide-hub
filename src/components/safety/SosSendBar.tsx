import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Siren } from '@/components/icons';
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

const BAR =
  'flex min-h-14 w-full items-center gap-2.5 rounded-container px-4 py-2 text-left no-underline';
const ALARM = 'bg-destructive text-destructive-foreground disabled:opacity-60';

function BarLabel({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
  return (
    <>
      <Siren size={20} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-15 font-bold">{title}</span>
        {detail && <span className="block text-xs">{detail}</span>}
      </span>
    </>
  );
}

/**
 * The SOS button of the Hub menu, two taps from any page. It always asks before
 * sending. Members without friends do not see it: nobody could be alerted.
 */
export function SosSendBar({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { getFriends, hasLoaded, error, refetch } = useUserRelationships();
  const { audience, contactIds } = useSosContacts();

  const friendIds = getFriends().map((f) =>
    f.user_id === user?.id ? f.target_user_id : f.user_id,
  );
  // Until the choice is known the button stays usable: the server picks the
  // recipients, so a failed load of the setting must not block an SOS.
  const recipientIds =
    audience === 'chosen' ? friendIds.filter((id) => contactIds.includes(id)) : friendIds;
  const { sendSOS, canSend, loading, cooldownSeconds } = useSOS(recipientIds);
  const profiles = useFriendProfiles(recipientIds, audience === 'chosen');

  const title = t('sos.sendTitle', 'Send SOS');

  if (error) {
    return (
      <button type="button" onClick={() => void refetch()} className={cn(BAR, ALARM)}>
        <BarLabel
          title={title}
          detail={`${t('pages.friends.loadError', 'Could not load your friends.')} ${t('common.tryAgain', 'Try again')}`}
        />
      </button>
    );
  }
  if (hasLoaded && friendIds.length === 0) return null;
  if (audience === 'chosen' && hasLoaded && recipientIds.length === 0) {
    return (
      <LocalizedLink
        to="/hub/friends?tab=sos"
        onClick={onNavigate}
        className={cn(BAR, 'bg-muted text-foreground')}
      >
        <BarLabel
          title={title}
          detail={t(
            'sos.contacts.nobody',
            'Nobody is chosen, so an SOS would reach no one. Choose at least one person.',
          )}
        />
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

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button type="button" disabled={!canSend} className={cn(BAR, ALARM)}>
          <BarLabel
            title={loading ? t('sos.sending') : title}
            detail={
              cooldownSeconds > 0
                ? wait
                : hasLoaded &&
                  t('sos.reaches', {
                    count: recipientIds.length,
                    defaultValue_one: 'Alerts {{count}} person',
                    defaultValue: 'Alerts {{count}} people',
                  })
            }
          />
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('sos.confirmTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {audience === 'chosen'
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
