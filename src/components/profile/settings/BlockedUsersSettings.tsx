import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Ban } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useBlockedUsers } from '@/hooks/useBlockedUsers';

/** The one place to see and undo blocks; blocking itself happens on a profile. */
export function BlockedUsersSettings() {
  const { t } = useTranslation();
  const { list, unblock } = useBlockedUsers();
  const people = list.data ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle icon={Ban}>{t('settings.blocked.title', 'Blocked members')}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(
            'settings.blocked.description',
            'Members you blocked. Block someone from their profile.',
          )}
        </p>
      </CardHeader>
      <CardContent>
        {list.isLoading ? (
          <TrackLoader label={t('settings.blocked.loading', 'Loading blocked members')} />
        ) : people.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('settings.blocked.empty', 'No one blocked.')}
          </p>
        ) : (
          <ul className="flex flex-col">
            {people.map((p) => {
              const name =
                p.display_name ||
                (p.username ? `@${p.username}` : t('settings.blocked.member', 'Member'));
              return (
                <li
                  key={p.user_id}
                  className="flex items-center gap-2.5 border-b border-border py-2 last:border-b-0"
                >
                  <Avatar className="h-auto w-auto max-h-8 max-w-8 rounded-element">
                    <AvatarImage
                      src={p.avatar_url ?? undefined}
                      alt=""
                      className="aspect-auto h-auto w-auto max-h-8 max-w-8"
                    />
                    <AvatarFallback className="size-8">
                      {name.replace('@', '').charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={unblock.isPending}
                    onClick={() => unblock.mutate(p.user_id)}
                    aria-label={t('settings.blocked.unblockName', 'Unblock {{name}}', { name })}
                  >
                    {t('settings.blocked.unblock', 'Unblock')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
