import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Monitor } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useToast } from '@/hooks/use-toast';
import { useSignedInSessions } from '@/hooks/useAccountSecurity';

/** Settings → Security: where you're signed in. Never shows IP addresses. */
export function SignedInSessions() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { list, signOutOne, signOutOthers } = useSignedInSessions();
  const sessions = list.data ?? [];
  const others = sessions.filter((s) => !s.is_current);
  const date = (iso: string) =>
    new Intl.DateTimeFormat(i18n?.language, { dateStyle: 'medium' }).format(new Date(iso));

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast({ title: done });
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
          {t('settings.sessions.title', { defaultValue: "Where you're signed in" })}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('settings.sessions.body', {
            defaultValue:
              'Sign out a device you no longer use or do not recognise. It may stay signed in for up to an hour.',
          })}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {list.isLoading ? (
          <TrackLoader
            label={t('settings.sessions.loading', { defaultValue: 'Loading sign-ins' })}
          />
        ) : list.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t('settings.sessions.error', { defaultValue: 'Could not load your sign-ins.' })}
          </p>
        ) : (
          <ul className="flex flex-col">
            {sessions.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-4 border-b border-border py-2 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {s.device}
                    {s.is_current && (
                      <Badge variant="secondary">
                        {t('settings.sessions.thisDevice', { defaultValue: 'This device' })}
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('settings.sessions.meta', {
                      defaultValue: 'Signed in {{signedIn}} · last active {{lastActive}}',
                      signedIn: date(s.signed_in_at),
                      lastActive: date(s.last_active),
                    })}
                  </p>
                </div>
                {!s.is_current && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={signOutOne.isPending && signOutOne.variables === s.id}
                    onClick={() =>
                      run(
                        () => signOutOne.mutateAsync(s.id),
                        t('settings.sessions.signedOut', { defaultValue: 'Signed out.' }),
                      )
                    }
                  >
                    {t('settings.sessions.signOut', { defaultValue: 'Sign out' })}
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
            loading={signOutOthers.isPending}
            onClick={() =>
              run(
                () => signOutOthers.mutateAsync(),
                t('settings.sessions.othersOut', { defaultValue: 'Signed out everywhere else.' }),
              )
            }
          >
            {t('settings.sessions.signOutOthers', { defaultValue: 'Sign out everywhere else' })}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
