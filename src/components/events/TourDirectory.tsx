import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RETREAT_SOURCES, TOUR_SOURCES } from '@/lib/tourSources';
import { Compass, Leaf, Search, SlidersHorizontal, ChevronDown } from '@/components/icons';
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
  TOUR_PAGE_TYPES,
  tourSectionPath,
  type TourSection,
  TOUR_AUDIENCES,
  parseTourFilters,
  tourFiltersToParams,
  type TourFilters,
} from '@/lib/tours';

/** Copy that differs between the Tours and Retreats sections. */
const RETREAT_COPY_KEYS = new Set([
  'eyebrow',
  'title',
  'opening',
  'explore',
  'sourceCount',
  'filters',
  'search',
  'searchHint',
  'error',
  'empty',
  'emptyPast',
  'emptyFiltered',
  'count',
  'loadMore',
  'moreError',
  'past',
  'checkOperator',
]);

/**
 * The catalogue page for tour_departures. `section` picks Tours
 * (/events/tours, every type but retreats) or Retreats (/events/retreats);
 * list_tours scopes rows and option lists to the section server-side.
 */
export function TourDirectory({ section }: { section: TourSection }) {
  const { t: translate, i18n } = useTranslation();
  const retreats = section === 'retreats';
  const t = ((key: string, options?: unknown) => {
    const name = key.replace(/^events\.tour\./, '');
    const resolved = retreats && RETREAT_COPY_KEYS.has(name) ? `events.retreat.${name}` : key;
    return String(translate(resolved, options as never));
  }) as unknown as typeof translate;
  const sources = retreats ? RETREAT_SOURCES : TOUR_SOURCES;
  const SectionIcon = retreats ? Leaf : Compass;
  const path = tourSectionPath(section);
  const [params, setParams] = useSearchParams();
  const filters = parseTourFilters(params);
  const query = useTourList(filters, undefined, section);
  const past = filters.when === 'past';
  const advancedFilterCount = [
    'operator',
    'type',
    'audience',
    'length',
    'month',
    'available',
  ].filter((key) => Boolean(filters[key as keyof TourFilters])).length;
  const filtered = Object.entries(filters).some(([key, value]) => key !== 'when' && Boolean(value));
  const update = (patch: Partial<TourFilters>) =>
    setParams(tourFiltersToParams({ ...filters, ...patch }), { replace: true });
  useMeta({
    title: t('events.tour.title'),
    description: t('events.tour.opening'),
    canonicalPath: path,
  });
  const selectClass =
    'min-h-11 w-full rounded-element border border-border-hairline bg-background px-4 text-base md:text-sm transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  const allSelects: {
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
      options: TOUR_PAGE_TYPES.map((value) => ({ value, label: t(`events.tour.type.${value}`) })),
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
  // Retreats are one type, so the type filter would offer a single choice.
  const selects = allSelects.filter(({ field }) => !(retreats && field === 'type'));
  return (
    <PageContainer className="pb-12">
      <div className="mb-8">
        <EventsDirectoryNav active={section} />
      </div>
      <header className="mb-8 grid items-end gap-6 border-b border-border-hairline pb-8 md:grid-cols-[1fr_auto] md:gap-12 md:pb-10">
        <div>
          <p className="mb-4 flex items-center gap-2 text-13 font-semibold text-muted-foreground">
            <SectionIcon className="h-4 w-4" aria-hidden />
            {t('events.tour.eyebrow')}
          </p>
          <h1 className="font-display text-6xl leading-none tracking-tight md:text-8xl">
            {t('events.tour.title')}
          </h1>
          <p className="mt-6 max-w-reading text-base leading-relaxed text-muted-foreground">
            {t('events.tour.opening')}
          </p>
        </div>
        <a
          href="#tour-results"
          className="group inline-flex min-h-12 items-center justify-between gap-8 rounded-element bg-card px-6 py-4 text-sm font-semibold no-underline transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>
            <span className="block">{t('events.tour.explore')}</span>
            <span className="mt-1 block text-13 font-normal text-muted-foreground">
              {t('events.tour.sourceCount', { count: sources.length })}
            </span>
          </span>
          <ChevronDown
            className="h-5 w-5 transition-transform motion-safe:group-hover:translate-y-0.5"
            aria-hidden
          />
        </a>
      </header>
      <form
        onSubmit={(event) => event.preventDefault()}
        className="mb-8 grid items-start gap-2 rounded-container border border-border-hairline bg-card p-2 md:grid-cols-[1fr_auto]"
        aria-label={t('events.tour.filters')}
      >
        <div className="grid grid-cols-2 gap-2 md:grid-cols-[2fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <label className="sr-only" htmlFor="tour-search">
              {t('events.tour.search')}
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute start-4 top-3.5 h-4 w-4 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="tour-search"
                type="search"
                className="h-11 border-transparent bg-transparent text-foreground placeholder:text-muted-foreground ps-11 shadow-none focus:bg-background"
                value={filters.q}
                onChange={(event) => update({ q: event.target.value })}
                placeholder={t('events.tour.searchHint')}
                maxLength={160}
              />
            </div>
          </div>
          {selects
            .filter(({ field }) => field === 'destination' || field === 'when')
            .map(({ field, label, options }) => (
              <label key={field} className="min-w-0 text-13 font-semibold">
                <span className="sr-only">{label}</span>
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
                  {field !== 'when' && <option value="">{label}</option>}
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
        </div>
        <details className="group/filters md:contents" open={advancedFilterCount > 0 || undefined}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-element px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {t('events.tour.moreFilters', 'More filters')}
            {advancedFilterCount > 0 && (
              <span className="rounded-full bg-foreground px-2 py-0.5 text-xs tabular-nums text-background">
                {advancedFilterCount}
              </span>
            )}
            <ChevronDown
              className="h-4 w-4 transition-transform group-open/filters:rotate-180"
              aria-hidden
            />
          </summary>
          <div className="col-span-full grid gap-4 border-t border-border-hairline p-4 sm:grid-cols-2 lg:grid-cols-3">
            {selects
              .filter(({ field }) => field !== 'destination' && field !== 'when')
              .map(({ field, label, options }) => (
                <label key={field} className="space-y-2 text-13 font-semibold">
                  <span className="block">{label}</span>
                  <select
                    className={selectClass}
                    value={String(filters[field])}
                    onChange={(event) => update({ [field]: event.target.value })}
                  >
                    <option value="">{t('events.tour.any')}</option>
                    {options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            <label className="space-y-2 text-13 font-semibold">
              <span className="block">{t('events.tour.month')}</span>
              <Input
                type="month"
                className="h-12 border-border-hairline bg-background shadow-none"
                value={filters.month}
                onChange={(event) => update({ month: event.target.value })}
              />
            </label>
            {!past && (
              <label className="inline-flex min-h-12 items-center gap-4 self-end text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-foreground"
                  checked={filters.available}
                  onChange={(event) => update({ available: event.target.checked })}
                />
                {t('events.tour.availableOnly')}
              </label>
            )}
          </div>
        </details>
        {filtered && (
          <div className="col-span-full flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update({ ...EMPTY_TOUR_FILTERS, when: filters.when })}
            >
              {t('events.tour.clear')}
            </Button>
          </div>
        )}
      </form>
      <section id="tour-results" aria-label={t('events.tour.title')} className="scroll-mt-32">
        {query.isError && !query.isFetchNextPageError ? (
          <ErrorState title={t('events.tour.error')} onRetry={() => void query.refetch()} />
        ) : query.isLoading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className="overflow-hidden rounded-container bg-card"
                aria-hidden="true"
              >
                <Skeleton className="aspect-video w-full rounded-none" />
                <div className="space-y-4 p-6">
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="h-6 w-4/5" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="mt-6 h-5 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : !query.data?.items.length ? (
          <EmptyState
            icon={SectionIcon}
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
            <p className="mb-6 text-sm font-semibold" role="status" aria-live="polite">
              {t('events.tour.count', { count: query.data.total })}
            </p>
            <ul ref={packPhotoGrid} className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {query.data.items.map((tour) => (
                <li key={tour.id} className="h-full">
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
      </section>
      <details className="mt-10 bg-card rounded-element border border-border-hairline p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          {t('events.tour.sources')} ({sources.length})
        </summary>
        <ul className="mt-4 grid gap-2 text-13 sm:grid-cols-2 lg:grid-cols-3">
          {sources.map((source) => (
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
