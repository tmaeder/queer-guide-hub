import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { SosPractice } from '@/components/safety/SosPractice';
import { useSosAudience } from '@/hooks/useSosAudience';

/** Three steps above the SOS contact list, and a way to try them without alerting anyone. */
export function SosQuickGuide() {
  const { t } = useTranslation();
  const { recipientIds, confirmText, hasLoaded, loaded } = useSosAudience();
  const steps = [
    [
      t('sos.quick.chooseTitle', 'Choose'),
      t('sos.quick.choose', 'Switch on who should get your SOS.'),
    ],
    [
      t('sos.quick.sendTitle', 'Send'),
      t('sos.quick.send', 'Open the Hub menu, tap “SOS” at the top and confirm.'),
    ],
    [
      t('sos.quick.thenTitle', 'What happens'),
      t(
        'sos.quick.then',
        'Your contacts get a message right away, with your location if your device shares it.',
      ),
    ],
  ];

  return (
    <div className="flex flex-col gap-4 text-sm">
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {steps.map(([title, text], i) => (
          <li key={title} className="flex items-start gap-2.5">
            <span
              aria-hidden
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background"
            >
              {i + 1}
            </span>
            <span>
              <span className="block text-15 font-bold">{title}</span>
              {text}
            </span>
          </li>
        ))}
      </ol>
      <p>
        {t(
          'sos.notEmergency',
          'SOS does not call the police or an ambulance. In immediate danger, call the emergency number first.',
        )}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {hasLoaded && loaded && recipientIds.length > 0 && (
          <SosPractice confirmText={confirmText} />
        )}
        <LocalizedLink to="/sos" className="inline-flex min-h-11 items-center underline">
          {t('sos.howItWorks', 'How SOS works')}
        </LocalizedLink>
      </div>
    </div>
  );
}
