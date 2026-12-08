import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { BellOff, KeyRound, LogOut, ShieldCheck, Smartphone } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import {
  useSignOutEverywhereElse,
  useSignedInSessions,
  useTwoFactor,
} from '@/hooks/useAccountSecurity';
import { useMessageDevices } from '@/hooks/useMessageDevices';
import { SwitchField } from './fields';

interface Props {
  privacy: { discreet_notifications?: boolean; quick_exit?: boolean };
  hasPasskey: boolean;
  onPrivacyChange: (field: string, value: boolean) => void;
}

function StatusRow({
  icon: Icon,
  label,
  on,
  onText,
  offText,
}: {
  icon: typeof KeyRound;
  label: string;
  on: boolean;
  onText: string;
  offText: string;
}) {
  return (
    <li className="flex items-center gap-2.5 py-2">
      <Icon size={18} aria-hidden className="shrink-0 text-muted-foreground" />
      <span className="flex-1 text-sm font-medium">{label}</span>
      <Badge variant={on ? 'secondary' : 'outline'}>{on ? onText : offText}</Badge>
    </li>
  );
}

/**
 * Top of Settings → Security: every protection in one place, with the
 * switches that change what the member sees, and the one "Sign out everywhere
 * else". The detail cards below keep their per-item actions.
 *
 * Discreet notifications and quick exit are here as well as (for discreet)
 * Settings → Privacy, because a member looking for "how do I stay safe" opens
 * Security, not the visibility controls.
 */
export function SecurityOverview({ privacy, hasPasskey, onPrivacyChange }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { factors } = useTwoFactor();
  const sessions = useSignedInSessions().list;
  const devices = useMessageDevices().list;
  const signOutOthers = useSignOutEverywhereElse();
  const [confirm, setConfirm] = useState(false);

  const twoFactorOn = (factors.data ?? []).some((f) => f.status === 'verified');
  const otherSessions = (sessions.data ?? []).filter((s) => !s.is_current).length;
  const otherDevices = (devices.data ?? []).filter((d) => !d.thisDevice).length;
  const others = otherSessions + otherDevices;

  const on = t('settings.security.overview.on', { defaultValue: 'On' });
  const off = t('settings.security.overview.off', { defaultValue: 'Off' });

  const run = async () => {
    setConfirm(false);
    try {
      const r = await signOutOthers.mutateAsync();
      toast({
        title: t('settings.security.overview.signedOut', {
          defaultValue: 'Signed out everywhere else. Removed {{count}} message key(s).',
          count: r.devices,
        }),
      });
    } catch (e) {
      toast({
        title: t('common.error', 'Error'),
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle icon={ShieldCheck}>
          {t('settings.security.overview.title', { defaultValue: 'Your protections' })}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y divide-border">
          <StatusRow
            icon={KeyRound}
            label={t('settings.security.overview.passkey', { defaultValue: 'Passkey' })}
            on={hasPasskey}
            onText={on}
            offText={off}
          />
          <StatusRow
            icon={Smartphone}
            label={t('settings.security.overview.twoFactor', {
              defaultValue: 'Two-factor sign-in',
            })}
            on={twoFactorOn}
            onText={on}
            offText={off}
          />
        </ul>

        <SwitchField
          id="security_discreet_notifications"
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
          id="security_quick_exit"
          icon={LogOut}
          label={t('settings.security.quickExit.label', { defaultValue: 'Quick exit button' })}
          description={t('settings.security.quickExit.description', {
            defaultValue:
              'A button in the corner of every page that leaves for a weather site at once. Back will not return to the page you were reading, but earlier pages stay in your browser history: use a private window if that matters.',
          })}
          checked={privacy.quick_exit === true}
          onChange={(v) => onPrivacyChange('quick_exit', v)}
        />

        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            {others > 0
              ? t('settings.security.overview.othersSome', {
                  defaultValue:
                    'Signed in elsewhere: {{sessions}} other sign-in(s), {{devices}} other browser(s) that can read your messages.',
                  sessions: otherSessions,
                  devices: otherDevices,
                })
              : t('settings.security.overview.othersNone', {
                  defaultValue: 'You are signed in only here.',
                })}
          </p>
          {others > 0 && (
            <Button
              variant="outline"
              className="self-start sm:self-auto"
              loading={signOutOthers.isPending}
              onClick={() => setConfirm(true)}
            >
              {t('settings.devices.signOutOthers', { defaultValue: 'Sign out everywhere else' })}
            </Button>
          )}
        </div>
      </CardContent>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.devices.confirmOthersTitle', {
                defaultValue: 'Sign out everywhere else?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.devices.confirmOthersBody', {
                defaultValue:
                  'Every other browser is signed out and its message key removed. Only this browser stays signed in.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run()}>
              {t('settings.devices.signOutOthers', { defaultValue: 'Sign out everywhere else' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
