import { useEffect, useState } from 'react';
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
import { Lock, ShieldAlert } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useMessageDevices } from '@/hooks/useMessageDevices';
import { acknowledgeChange, getPins, onTrustChange } from '@/lib/e2ee/session';
import type { OwnDevice } from '@/lib/e2ee/session';

/** Settings → Sign-in & security: the browsers that can read your messages. */
export function MessageDevicesSettings() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { list, revoke, removeAllOthers } = useMessageDevices();
  const [confirm, setConfirm] = useState<OwnDevice | 'others' | null>(null);
  const [newDevice, setNewDevice] = useState(() =>
    user ? !!getPins(user.id)[user.id]?.changed : false,
  );

  useEffect(() => {
    if (!user) return;
    return onTrustChange(() => setNewDevice(!!getPins(user.id)[user.id]?.changed));
  }, [user]);

  const devices = list.data ?? [];
  const others = devices.filter((d) => !d.thisDevice);
  const date = (iso: string) =>
    new Intl.DateTimeFormat(i18n?.language, { dateStyle: 'medium' }).format(new Date(iso));

  const run = async () => {
    const target = confirm;
    setConfirm(null);
    try {
      if (target === 'others') {
        const n = await removeAllOthers.mutateAsync();
        toast({
          title: t('settings.devices.othersRemoved', {
            defaultValue: 'Signed out everywhere else. Removed {{count}} device(s).',
            count: n,
          }),
        });
      } else if (target) {
        await revoke.mutateAsync(target.id);
        toast({ title: t('settings.devices.removed', { defaultValue: 'Device removed.' }) });
      }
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
        <CardTitle icon={Lock}>
          {t('settings.devices.title', { defaultValue: 'Message encryption devices' })}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('settings.devices.body', {
            defaultValue:
              'Each browser you use for messages has its own key. Remove one you no longer use or do not recognise: it gets no keys for new messages after that.',
          })}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {newDevice && user && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-element bg-muted px-4 py-2 text-sm"
          >
            <ShieldAlert size={16} aria-hidden />
            <span className="flex-1">
              {t('settings.devices.newDevice', {
                defaultValue:
                  'A new device was added to your account. If it was not you, sign out everywhere else and change your password.',
              })}
            </span>
            <Button size="sm" variant="ghost" onClick={() => acknowledgeChange(user.id, user.id)}>
              {t('settings.devices.itWasMe', { defaultValue: 'It was me' })}
            </Button>
          </div>
        )}

        {list.isLoading ? (
          <TrackLoader label={t('settings.devices.loading', { defaultValue: 'Loading devices' })} />
        ) : devices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('settings.devices.none', {
              defaultValue:
                'No devices yet. A browser gets a key the first time you open Messages.',
            })}
          </p>
        ) : (
          <ul className="flex flex-col">
            {devices.map((d) => (
              <li
                key={d.id}
                className="flex items-center gap-4 border-b border-border py-2 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {t('settings.devices.added', {
                      defaultValue: 'Added {{date}}',
                      date: date(d.createdAt),
                    })}
                    {d.thisDevice && (
                      <Badge variant="outline">
                        {t('settings.devices.thisBrowser', { defaultValue: 'This browser' })}
                      </Badge>
                    )}
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {t('settings.devices.key', { defaultValue: 'Key' })} {d.keyId}
                  </p>
                </div>
                {!d.thisDevice && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={revoke.isPending}
                    onClick={() => setConfirm(d)}
                    aria-label={t('settings.devices.removeOne', {
                      defaultValue: 'Remove device added {{date}}',
                      date: date(d.createdAt),
                    })}
                  >
                    {t('settings.devices.remove', { defaultValue: 'Remove' })}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {others.length > 0 && (
          <Button
            variant="outline"
            className="self-start"
            disabled={removeAllOthers.isPending}
            onClick={() => setConfirm('others')}
          >
            {t('settings.devices.signOutOthers', { defaultValue: 'Sign out everywhere else' })}
          </Button>
        )}
      </CardContent>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'others'
                ? t('settings.devices.confirmOthersTitle', {
                    defaultValue: 'Sign out everywhere else?',
                  })
                : t('settings.devices.confirmTitle', { defaultValue: 'Remove this device?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'others'
                ? t('settings.devices.confirmOthersBody', {
                    defaultValue:
                      'Every other browser is signed out and its message key removed. Only this browser stays signed in.',
                  })
                : t('settings.devices.confirmBody', {
                    defaultValue:
                      'It gets no keys for new messages. If it is still signed in, it can sign in again and get a new key: use Sign out everywhere else for a lost device.',
                  })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run()}>
              {confirm === 'others'
                ? t('settings.devices.signOutOthers', { defaultValue: 'Sign out everywhere else' })
                : t('settings.devices.remove', { defaultValue: 'Remove' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
