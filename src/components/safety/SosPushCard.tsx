import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Bell } from '@/components/icons';
import { usePushSubscription } from '@/hooks/usePushSubscription';

/** Turning on push where its purpose is explained: an SOS that only sits in the inbox is easy to miss. */
export function SosPushCard() {
  const { t } = useTranslation();
  const push = usePushSubscription();
  return (
    <div className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2.5 text-sm">
        <Bell size={18} aria-hidden className="mt-px shrink-0" />
        <span role="status">
          {push.subscribed
            ? t('sos.push.on', 'Notifications are on for this device.')
            : push.supported
              ? t('sos.push.off', 'Notifications are off on this device, so you could miss an SOS.')
              : t(
                  'sos.push.unsupported',
                  'This browser cannot show notifications here. You see an SOS when you open Queer Guide.',
                )}
          {push.error && <span className="block text-destructive">{push.error}</span>}
        </span>
      </p>
      {push.supported && !push.subscribed && (
        <Button onClick={() => void push.subscribe()} disabled={push.pending}>
          {t('settings.push.turnOn', 'Turn on')}
        </Button>
      )}
    </div>
  );
}
