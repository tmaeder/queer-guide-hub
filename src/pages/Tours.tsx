import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TOUR_SOURCES } from '@/lib/tourSources';
import { Compass } from '@/components/icons';
import { useMeta } from '@/hooks/useMeta';
import { useTourList } from '@/hooks/useTours';
import { EventsDirectoryNav } from '@/components/events/EventsDirectoryNav';
import { TourCard } from '@/components/events/TourCard';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import {
  EMPTY_TOUR_FILTERS,
  tourDestinationLabel,
  TOUR_TYPES,
  TOUR_AUDIENCES,
  parseTourFilters,
  tourFiltersToParams,
  type TourFilters,
} from '@/lib/tours';

export default function Tours() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const filters = parseTourFilters(params);
  const query = useTourList(filters);
  const past = filters.when === 'past';
  const filtered = Object.entries(filters).some(([key, value]) => key !== 'when' && Boolean(value));
  const update = (patch: Partial<TourFilters>) =>
    setParams(tourFiltersToParams({ ...filters, ...patch }), { replace: true });
  useMeta({
    title: t('events.tour.title'),
    description: t('events.tour.opening'),
    canonicalPath: '/events/tours',
  });
  const selectClass =
    'min-h-11 w-full rounded-element border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  const selects: {
    field: keyof TourFilters;
    label: string;
    options: { value: string; label: string }[];
  }[] = [
    {
      field: 'when',
      label: t('events.tour.when'),
      options: ['upcoming', 'past'].map((value) => ({ value, label: t(`events.tour.${value}`) })),
    },
    {
      field: 'destination',
      label: t('events.tour.destinations'),
      options: (query.data?.destinations ?? []).map((value) => ({
        value,
        label: tourDestinationLabel(value, i18n.language || 'en', t),
      })),
    },
    {
      field: 'operator',
      label: t('events.tour.operator'),
      options: (query.data?.operators ?? []).map((value) => ({ value, label: value })),
    },
    {
      field: 'type',
      label: t('events.tour.typeLabel'),
      options: TOUR_TYPES.map((value) => ({ value, label: t(`events.tour.type.${value}`) })),
    },
    {
      field: 'audience',
      label: t('events.tour.audienceLabel'),
      options: TOUR_AUDIENCES.map((value) => ({
        value,
        label: t(`events.tour.audience.${value}`),
      })),
    },
    {
      field: 'length',
      label: t('events.tour.length'),
      options: ['short', 'week', 'long'].map((value) => ({
        value,
        label: t(`events.tour.lengths.${value}`),
      })),
    },
  ];
  return (
    <PageContainer className="pb-12">
      <header className="space-y-4 py-4 md:py-8">
        <EventsDirectoryNav active="tours" />
        <h1 className="font-display text-headline leading-tight md:text-display">
          {t('events.tour.title')}
        </h1>
        <p className="max-w-reading text-muted-foreground">{t('events.tour.opening')}</p>
      </header>
      <form
        onSubmit={(event) => event.preventDefault()}
        className="mb-8 space-y-4 rounded-container border border-border-hairline bg-card p-4"
        aria-label={t('events.tour.filters')}
      >
        <label className="block text-13 font-semibold" htmlFor="tour-search">
          {t('events.tour.search')}
        </label>
        <Input
          id="tour-search"
          type="search"
          value={filters.q}
          onChange={(event) => update({ q: event.target.value })}
          placeholder={t('events.tour.searchHint')}
          maxLength={160}
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {selects.map(({ field, label, options }) => (
            <label key={field} className="space-y-1 text-13 font-semibold">
              <span>{label}</span>
              <select
                className={selectClass}
                value={String(filters[field])}
                onChange={(event) =>
                  update({
                    [field]: event.target.value,
                    ...(field === 'when' && event.target.value === 'past'
                      ? { available: false }
                      : {}),
                  })
                }
              >
                {field !== 'when' && <option value="">{t('events.tour.any')}</option>}
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="space-y-1 text-13 font-semibold">
            <span>{t('events.tour.month')}</span>
            <Input
              type="month"
              value={filters.month}
              onChange={(event) => update({ month: event.target.value })}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          {!past && (
            <label className="inline-flex min-h-11 items-center gap-2 text-13">
              <input
                type="checkbox"
                checked={filters.available}
                onChange={(event) => update({ available: event.target.checked })}
              />
              {t('events.tour.availableOnly')}
            </label>
          )}
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update({ ...EMPTY_TOUR_FILTERS, when: filters.when })}
            >
              {t('events.tour.clear')}
            </Button>
          )}
        </div>
      </form>
      {query.isError && !query.isFetchNextPageError ? (
        <ErrorState title={t('events.tour.error')} onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-72 rounded-container" />
          ))}
        </div>
      ) : !query.data?.items.length ? (
        <EmptyState
          icon={Compass}
          title={t(past ? 'events.tour.emptyPast' : 'events.tour.empty')}
          description={t(filtered ? 'events.tour.emptyFiltered' : 'events.tour.checkOperator')}
          variant={filtered ? 'filtered' : 'empty'}
          onResetFilters={
            filtered ? () => update({ ...EMPTY_TOUR_FILTERS, when: filters.when }) : undefined
          }
          resetFiltersLabel={t('events.tour.clear')}
        />
      ) : (
        <>
          <p className="mb-4 text-13 text-muted-foreground" aria-live="polite">
            {t('events.tour.count', { count: query.data.total })}
          </p>
          <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {query.data.items.map((tour) => (
              <li key={tour.id}>
                <TourCard tour={tour} past={past} risks={query.data?.destination_risks} />
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <div className="mt-8 flex flex-col items-center gap-2">
              <Button
                variant="outline"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {t('events.tour.loadMore')}
              </Button>
              {query.isFetchNextPageError && (
                <p role="status" className="text-13 text-muted-foreground">
                  {t('events.tour.moreError')}
                </p>
              )}
            </div>
          )}
        </>
      )}
      <details className="mt-8 rounded-element border border-border-hairline p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          {t('events.tour.sources')} ({TOUR_SOURCES.length})
        </summary>
        <ul className="mt-4 grid gap-2 text-13 sm:grid-cols-2 lg:grid-cols-3">
          {TOUR_SOURCES.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.name}
              </a>
            </li>
          ))}
        </ul>
      </details>
      <p className="mt-8 max-w-reading text-13 text-muted-foreground">
        {t('events.tour.checkOperator')}
      </p>
    </PageContainer>
  );
}
