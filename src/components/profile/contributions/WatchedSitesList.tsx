/**
 * WatchedSitesList — owner-only manager for watched sites (/me → Contributions).
 * Lists the user's watches with last-checked / import counts; toggle active or
 * remove. Adding new watches happens from /submit after a URL scan.
 */

import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Trash2, ExternalLink } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import { useWatchedUrls } from '@/hooks/useWatchedUrls';
import { Skeleton } from '@/components/ui/skeleton';

function freqLabel(min: number, t: TFunction): string {
  if (min % 10080 === 0) {
    const count = min / 10080;
    return t('profile.watches.everyWeeks', { count, defaultValue: `every ${count}w` });
  }
  if (min % 1440 === 0) {
    const count = min / 1440;
    return t('profile.watches.everyDays', { count, defaultValue: `every ${count}d` });
  }
  if (min % 60 === 0) {
    const count = min / 60;
    return t('profile.watches.everyHours', { count, defaultValue: `every ${count}h` });
  }
  return t('profile.watches.everyMinutes', { count: min, defaultValue: `every ${min}m` });
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function WatchedSitesList() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { watches, isLoading, toggleWatch, removeWatch } = useWatchedUrls();

  if (isLoading) {
    return (
      <div
        className="flex flex-col gap-2"
        role="status"
        aria-label={t('profile.watches.loading', { defaultValue: 'Loading watched sites' })}
      >
        <Skeleton animation={false} className="h-16 w-full rounded-element" />
        <Skeleton animation={false} className="h-16 w-full rounded-element" />
      </div>
    );
  }
  if (watches.length === 0) {
    return (
      <p className="text-13 text-muted-foreground">
        {t('profile.watches.empty', {
          defaultValue:
            'No watched sites yet. Scan a link on the Submit page, then choose “Watch this site” to auto-import new content.',
        })}
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {watches.map((w) => (
        <li key={w.id} className="flex items-center gap-2 rounded-element p-4 bg-surface-container">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <a
                href={w.url}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-sm font-medium"
                title={w.url}
              >
                {host(w.url)}
              </a>
              <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
            </div>
            <p className="text-xs text-muted-foreground">
              {freqLabel(w.frequency_minutes, t)}
              {' · '}
              {w.last_checked_at
                ? t('profile.watches.checked', {
                    date: new Date(w.last_checked_at).toLocaleDateString(i18n.language),
                    defaultValue: `checked ${new Date(w.last_checked_at).toLocaleDateString(i18n.language)}`,
                  })
                : t('profile.watches.notChecked', { defaultValue: 'not checked yet' })}
              {w.imported_count > 0 && (
                <>
                  {' '}
                  ·{' '}
                  <Badge variant="secondary" className="ml-2">
                    {t('profile.watches.imported', {
                      count: w.imported_count,
                      defaultValue: `${w.imported_count} imported`,
                    })}
                  </Badge>
                </>
              )}
            </p>
          </div>
          <Switch
            checked={w.is_active}
            onCheckedChange={(v) => toggleWatch.mutate({ id: w.id, is_active: v })}
            aria-label={
              w.is_active
                ? t('profile.watches.pause', { defaultValue: 'Pause watching' })
                : t('profile.watches.resume', { defaultValue: 'Resume watching' })
            }
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('profile.watches.remove', { defaultValue: 'Remove watch' })}
            onClick={async () => {
              try {
                await removeWatch.mutateAsync(w.id);
              } catch {
                toast({
                  title: t('profile.watches.removeFailed', {
                    defaultValue: 'Could not remove watch',
                  }),
                  variant: 'destructive',
                });
              }
            }}
          >
            <Trash2 size={16} />
          </Button>
        </li>
      ))}
    </ul>
  );
}
