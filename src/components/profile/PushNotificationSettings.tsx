import { Bell, BellOff } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { DiscreetModePrompt } from '@/components/safety/DiscreetModePrompt';
import { usePushSubscription } from '@/hooks/usePushSubscription';
import { useProfile } from '@/hooks/useProfile';

/**
 * Push notifications for this device, in Settings → Notifications.
 *
 * Turning push on enables the trip reminders (30 min before a reservation,
 * 30/7 days before a trip document expires); once on, a second switch adds
 * direct messages. Opt-in only. Hidden entirely when the browser doesn't
 * support PushManager or when VAPID isn't configured.
 */
export function PushNotificationSettings() {
  const { t } = useTranslation();
  const { supported, subscribed, pending, subscribe, unsubscribe, error } = usePushSubscription();
  const { profile, updateProfile } = useProfile();
  const dmPushEnabled = Boolean((profile as { dm_push_enabled?: boolean } | null)?.dm_push_enabled);

  if (!supported) return null;

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-start gap-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-element bg-muted/40">
            {subscribed ? <Bell size={18} /> : <BellOff size={18} />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold">
              {t('settings.push.title', 'Push notifications on this device')}
            </p>
            <p className="text-muted-foreground text-sm mb-2">
              {t(
                'settings.push.body',
                'Get a browser notification 30 minutes before each reservation.',
              )}
            </p>
            {error && <p className="text-destructive text-13 mb-2">{error}</p>}
          </div>
          <Button
            variant={subscribed ? 'outline' : 'default'}
            size="sm"
            onClick={subscribed ? unsubscribe : subscribe}
            disabled={pending}
          >
            {subscribed
              ? t('settings.push.turnOff', 'Turn off')
              : t('settings.push.turnOn', 'Turn on')}
          </Button>
        </div>

        {subscribed && (
          <div className="mt-4 flex items-center justify-between gap-4 pt-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {t('settings.push.dm.title', 'Direct messages')}
              </p>
              <p className="text-13 text-muted-foreground">
                {t('settings.push.dm.body', 'Notify me when someone sends me a message.')}
              </p>
            </div>
            <Switch
              checked={dmPushEnabled}
              onCheckedChange={(next) =>
                updateProfile({ dm_push_enabled: next } as unknown as Parameters<
                  typeof updateProfile
                >[0])
              }
              aria-label={t('settings.push.dm.title', 'Direct messages')}
            />
          </div>
        )}
        {subscribed && (
          <div className="mt-4">
            <DiscreetModePrompt
              mode="link"
              reason={t('safety.discreetPrompt.pushReason', {
                defaultValue:
                  'Notifications now show who wrote and what they said, on a screen others may see.',
              })}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
