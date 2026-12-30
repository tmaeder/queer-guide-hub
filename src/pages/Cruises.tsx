import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Ship } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useMeta } from '@/hooks/useMeta';
import { useCruiseList } from '@/hooks/useCruises';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { EventsDirectoryNav } from '@/components/events/EventsDirectoryNav';
import { CruiseCard } from '@/components/events/CruiseCard';
import { CruisesFilterBar } from '@/components/events/CruisesFilterBar';
import { PageContainer, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import {
  EMPTY_CRUISE_FILTERS,
  cruiseFiltersToParams,
  parseCruiseFilters,
  type CruiseListFilters,
} from '@/lib/cruise';

/**
 * /events/cruises: every queer cruise sailing with a cruise_sailings row.
 * `?when=past` shows the archive (sailings that have ended, newest first);
 * `?q=` searches title, ship, cruise line, operator and ports.
 * Keyed on that row, not on event_type, because the 'cruise' type still holds
 * boat parties and mislabelled bar nights. Each sailing is also an event, so
 * it appears in the normal events feed and its departure city as well.
 */
const Cruises = () => {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseCruiseFilters(searchParams);
  const {
    data,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useCruiseList(filters);
  const items = data?.items ?? [];
  const past = filters.when === 'past';
  // `when` is a view, not a filter: an empty archive is "no past cruises",
  // not "nothing matches".
  const filtered = Object.entries(filters).some(([k, v]) =>
    k === 'when' ? false : k === 'hideSoldOut' ? v === true : v !== null,
  );

  useMeta({
    title: t('events.cruise.page.title', 'Queer cruises'),
    description: t(
      'events.cruise.page.metaDescription',
      'Gay, lesbian and LGBTQ+ cruise sailings with ships, routes, ports and legal risk at each port.',
    ),
    canonicalPath: '/events/cruises',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Queer cruises',
      url: 'https://queer.guide/events/cruises',
      isPartOf: { '@type': 'WebSite', name: 'Queer Guide', url: 'https://queer.guide' },
    },
  });

  const setFilters = (next: CruiseListFilters) =>
    setSearchParams(cruiseFiltersToParams(next), { replace: true });

  return (
    <div className="min-h-screen">
      <PageContainer flush className="pb-8">
        <header className="flex flex-col gap-4 py-4 md:py-8">
          <EventsDirectoryNav active="cruises" />
          <div>
            <h1 className="font-display text-6xl leading-none tracking-tight md:text-8xl">
              {t('events.cruise.page.title', 'Queer cruises')}
            </h1>
            <p className="mt-2 max-w-reading text-muted-foreground">
              {t(
                'events.cruise.page.opening',
                'Full-ship charters and hosted groups for gay, lesbian and LGBTQ+ travellers. Each sailing lists its ship, route and the legal situation at every port.',
              )}
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <LocalizedLink to="/submit/event?event_type=cruise">
                {t('events.cruise.page.submit', 'Add a cruise')}
              </LocalizedLink>
            </Button>
          </div>
        </header>

        <div
          className={`sticky ${STICKY_UNDER_HEADER} z-20 mb-8 rounded-container border border-border-hairline bg-card p-2`}
        >
          <CruisesFilterBar filters={filters} onChange={setFilters} />
        </div>

        {/* A failed next page keeps the loaded trips on screen. */}
        {isError && !isFetchNextPageError ? (
          <ErrorState
            title={t('events.cruise.page.error', 'Cruises could not be loaded.')}
            onRetry={() => void refetch()}
          />
        ) : isLoading ? (
          <div className="grid grid-cols-12 gap-6" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="col-span-12 md:col-span-6 lg:col-span-4 overflow-hidden rounded-container bg-card"
              >
                <div className="aspect-[16/9] animate-pulse rounded-container bg-muted" />
                <div className="space-y-2 p-6">
                  <div className="h-3 w-24 animate-pulse rounded-badge bg-muted" />
                  <div className="h-6 w-3/4 animate-pulse rounded-element bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Ship}
            title={
              past
                ? t('events.cruise.page.emptyPast', 'No past cruises yet.')
                : t('events.cruise.page.empty', 'No cruises yet.')
            }
            description={
              filtered
                ? t('events.cruise.page.emptyFiltered', 'No sailing matches these filters.')
                : past
                  ? t(
                      'events.cruise.page.emptyPastHint',
                      'Sailings move here once they have ended.',
                    )
                  : t(
                      'events.cruise.page.emptyHint',
                      'Sailings are added as operators announce them.',
                    )
            }
            variant={filtered ? 'filtered' : 'empty'}
            onResetFilters={
              filtered
                ? () => setFilters({ ...EMPTY_CRUISE_FILTERS, when: filters.when })
                : undefined
            }
            resetFiltersLabel={t('events.cruise.page.clearFilters', 'Clear filters')}
          />
        ) : (
          <>
            <p className="mb-4 text-13 text-muted-foreground" aria-live="polite">
              {past
                ? t('events.cruise.page.countPast', 'Past trips: {{n}}', {
                    n: data?.total ?? 0,
                  })
                : t('events.cruise.page.count', 'Trips: {{n}}', { n: data?.total ?? 0 })}
            </p>
            <ul
              ref={packPhotoGrid}
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            >
              {items.map((c) => (
                <li key={c.event_id}>
                  <CruiseCard cruise={c} past={past} />
                </li>
              ))}
            </ul>
            {hasNextPage && (
              <div className="mt-8 flex flex-col items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => void fetchNextPage()}
                  loading={isFetchingNextPage}
                >
                  {t('events.cruise.page.loadMore', 'Load more trips')}
                </Button>
                {isFetchNextPageError && (
                  <p className="text-13 text-muted-foreground" role="status">
                    {t('events.cruise.page.loadMoreError', 'More trips could not be loaded.')}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </PageContainer>
    </div>
  );
};

export default Cruises;
