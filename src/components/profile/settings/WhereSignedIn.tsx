import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { Monitor } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import { useSignOutEverywhereElse, useSignedInSessions } from '@/hooks/useAccountSecurity';
import { useMessageDevices } from '@/hooks/useMessageDevices';
import { MessageDevicesSettings } from './MessageDevicesSettings';
import { SignedInSessions } from './SignedInSessions';

/**
 * Settings → Security: every sign-in and every browser that can read your
 * messages, with the one action that ends all of them but this one.
 */
export function WhereSignedIn() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const sessions = useSignedInSessions().list;
  const devices = useMessageDevices().list;
  const signOutOthers = useSignOutEverywhereElse();
  const [confirm, setConfirm] = useState(false);

  const otherSessions = (sessions.data ?? []).filter((s) => !s.is_current).length;
  const otherDevices = (devices.data ?? []).filter((d) => !d.thisDevice).length;
  const others = otherSessions + otherDevices;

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
        <CardTitle icon={Monitor}>
          {t('settings.security.where.title', { defaultValue: "Where you're signed in" })}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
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
        <SignedInSessions />
        <MessageDevicesSettings />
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
