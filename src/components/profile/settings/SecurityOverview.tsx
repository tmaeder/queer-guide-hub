import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BellOff, LogOut, Mail, ShieldCheck } from '@/components/icons';
import { SwitchField } from './fields';

interface Props {
  privacy: { discreet_notifications?: boolean; quick_exit?: boolean; login_alerts?: boolean };
  onPrivacyChange: (field: string, value: boolean) => void;
}

/**
 * Top of Settings → Security: the switches that change what someone looking
 * over your shoulder, or into your inbox, can learn.
 *
 * This is the only place these switches live. Privacy, Notifications and the
 * push card show their state and link here, because a member looking for "how
 * do I stay safe" opens Security, and two copies of a safety switch is how one
 * of them ends up saying something different from the other.
 */
export function SecurityOverview({ privacy, onPrivacyChange }: Props) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle icon={ShieldCheck}>
          {t('settings.security.overview.title', { defaultValue: 'Staying safe' })}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SwitchField
          id="discreet_notifications"
          icon={BellOff}
          label={t('settings.privacy.discreet.label', { defaultValue: 'Discreet notifications' })}
          description={t('settings.privacy.discreet.description', {
            defaultValue:
              'Lock-screen notifications and emails say only “New notification”: no names, no message text, and emails come from a neutral sender. Open the app to see what it is.',
          })}
          checked={privacy.discreet_notifications === true}
          onChange={(v) => onPrivacyChange('discreet_notifications', v)}
        />
        <SwitchField
          id="quick_exit"
          icon={LogOut}
          label={t('settings.security.quickExit.label', { defaultValue: 'Quick exit button' })}
          description={t('settings.security.quickExit.description', {
            defaultValue:
              'A button in the corner of every page that leaves for a weather site at once. Back will not return to the page you were reading, but earlier pages stay in your browser history: use a private window if that matters.',
          })}
          checked={privacy.quick_exit === true}
          onChange={(v) => onPrivacyChange('quick_exit', v)}
        />
        <SwitchField
          id="login_alerts"
          icon={Mail}
          label={t('settings.privacy.loginAlerts.label', {
            defaultValue: 'Email me about new sign-ins',
          })}
          description={t('settings.privacy.loginAlerts.description', {
            defaultValue:
              'When your account is signed in to from a device you have not used in 90 days. With discreet notifications on, the email says only “New notification”.',
          })}
          checked={privacy.login_alerts !== false}
          onChange={(v) => onPrivacyChange('login_alerts', v)}
        />
      </CardContent>
    </Card>
  );
}
