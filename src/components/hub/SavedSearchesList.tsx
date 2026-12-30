import { Bell, BellOff, Search, Trash2 } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { useNewsSavedSearches, type SavedSearch } from '@/hooks/useNewsSavedSearches';

function savedSearchUrl(search: SavedSearch): string {
  const params = new URLSearchParams();
  if (search.query) params.set('q', search.query);
  const filters = search.filters;
  if (typeof filters.sourceId === 'string' && filters.sourceId)
    params.set('source', filters.sourceId);
  if (filters.featured === true) params.set('featured', '1');
  const dateRange = filters.dateRange as { from?: string; to?: string } | undefined;
  if (dateRange?.from) params.set('date_from', dateRange.from);
  if (dateRange?.to) params.set('date_to', dateRange.to);
  const countries = filters.countryIds as string[] | undefined;
  const cities = filters.cityIds as string[] | undefined;
  if (countries?.[0]) params.set('country', countries[0]);
  if (cities?.[0]) params.set('city', cities[0]);
  return `/news${params.size ? `?${params.toString()}` : ''}`;
}

export function SavedSearchesList() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { searches, isLoading, remove, toggleAlert } = useNewsSavedSearches();

  if (isLoading) {
    return (
      <div
        className="flex flex-col gap-2"
        aria-label={t('common.loading', { defaultValue: 'Loading' })}
      >
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-16 rounded-element" />
        ))}
      </div>
    );
  }

  if (searches.length === 0) {
    return (
      <EmptyState
        icon={Search}
        title={t('hub.saved.noSearches', { defaultValue: 'No saved searches yet' })}
        description={t('hub.saved.noSearchesDescription', {
          defaultValue: 'Save a search from News to return to it here.',
        })}
      />
    );
  }

  return (
    <ul className="divide-y divide-border-hairline rounded-container border border-border-hairline">
      {searches.map((search) => (
        <li key={search.id} className="flex items-center gap-4 px-4 py-4">
          <LocalizedLink to={savedSearchUrl(search)} className="min-w-0 flex-1 no-underline">
            <p className="truncate text-sm font-semibold">{search.name}</p>
            <p className="truncate text-13 text-muted-foreground">
              {search.query || t('hub.saved.filteredNews', { defaultValue: 'Filtered news' })}
            </p>
          </LocalizedLink>
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            aria-label={
              search.alert_enabled
                ? t('hub.saved.disableAlert', { defaultValue: 'Disable alert' })
                : t('hub.saved.enableAlert', { defaultValue: 'Enable alert' })
            }
            onClick={async () => {
              try {
                await toggleAlert({ id: search.id, enabled: !search.alert_enabled });
              } catch {
                toast({
                  title: t('hub.saved.alertFailed', { defaultValue: 'Could not update alert' }),
                  variant: 'destructive',
                });
              }
            }}
          >
            {search.alert_enabled ? (
              <Bell className="h-4 w-4" aria-hidden />
            ) : (
              <BellOff className="h-4 w-4" aria-hidden />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            aria-label={t('hub.saved.deleteSearch', { defaultValue: 'Delete saved search' })}
            onClick={async () => {
              try {
                await remove(search.id);
              } catch {
                toast({
                  title: t('hub.saved.deleteFailed', {
                    defaultValue: 'Could not delete saved search',
                  }),
                  variant: 'destructive',
                });
              }
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}
