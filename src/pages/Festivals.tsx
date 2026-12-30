import { packPhotoGrid } from '@/components/ui/photoGrid';
import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { Fragment, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { PageContainer, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { FestivalCard } from '@/components/festivals/FestivalCard';
import { useFestivalTypeLabels } from '@/components/festivals/useFestivalTypeLabel';
import {
  ArrowRight,
  Calendar,
  MapPin,
  Search,
  X,
  SlidersHorizontal,
  ChevronDown,
} from '@/components/icons';
import { FilterChip } from '@/components/transit/FilterChip';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ErrorState } from '@/components/ui/EmptyState';
import { EventsDirectoryNav } from '@/components/events/EventsDirectoryNav';
import { Input } from '@/components/ui/input';
import { dateFnsLocaleFor } from '@/i18n/dateFnsLocale';
import {
  useFestivalDirectory,
  useUndatedFestivals,
  type Festival,
  type FestivalEdition,
} from '@/hooks/useFestivals';
import { useMeta } from '@/hooks/useMeta';
import {
  FESTIVAL_TYPES,
  countryName,
  festivalTiming,
  festivalTypeKey,
  type FestivalTypeKey,
} from '@/lib/festivals';
import { sharedDiscoveryParams } from '@/utils/eventsQueryString';
import { cn } from '@/lib/utils';

/**
 * /festivals — every festival and Pride with an edition still to come.
 *
 * One card per BRAND (public.festivals), showing its next edition. Editions
 * running today lead; the rest are grouped by the month they start, with a
 * month strip to jump through a year of dates. Type and search live in the
 * URL (`?type=pride&q=berlin`) so a filtered view can be shared.
 */

type Row = { festival: Festival; next: FestivalEdition | null };
type TypeFilter = FestivalTypeKey | 'all';

const monthKey = (iso: string) => iso.slice(0, 7);

export default function Festivals() {
  const { t, i18n } = useTranslation();
  const locale = dateFnsLocaleFor(i18n.language);
  const typeLabel = useFestivalTypeLabels();
  const { data, isLoading, isError, refetch } = useFestivalDirectory();
  const undated = useUndatedFestivals();
  const [params, setParams] = useSearchParams();

  const rawType = params.get('type');
  const type: TypeFilter =
    rawType && (FESTIVAL_TYPES as readonly string[]).includes(rawType)
      ? (rawType as FestivalTypeKey)
      : 'all';
  const discovery = sharedDiscoveryParams(params);
  const q = discovery.get('q') ?? '';
  const unannounced = params.get('status') === 'unannounced';
  const cities = (discovery.get('cities') ?? '')
    .split(',')
    .map((v) => v.trim().toLocaleLowerCase())
    .filter(Boolean);
  const from = discovery.get('from');
  const to = discovery.get('to');

  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (key === 'cities') next.delete('city');
        if (key === 'from') next.delete('start');
        if (key === 'to') next.delete('end');
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  useMeta({
    title: t('festivals.metaTitle', 'LGBTQ+ festivals and Prides | Queer Guide'),
    description: t(
      'festivals.directoryMeta',
      'Prides, leather weekends, bear weeks, film festivals and queer festivals worldwide, with dates and programme listings.',
    ),
    canonicalPath: '/festivals',
  });

  const all = useMemo<Row[]>(
    () =>
      unannounced
        ? (undated.data ?? []).map((festival) => ({ festival, next: null }))
        : (data ?? []),
    [unannounced, undated.data, data],
  );

  // Counts per type follow the search, so a chip never promises rows the
  // current search has already hidden.
  const searched = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    return all.filter(
      ({ festival: f, next }) =>
        (!cities.length || cities.some((city) => f.city?.toLocaleLowerCase() === city)) &&
        (!from || !next || (next.end_date ?? next.start_date).slice(0, 10) >= from) &&
        (!to || !next || next.start_date.slice(0, 10) <= to) &&
        (!needle ||
          [f.name, f.city, f.country, countryName(f.country, i18n.language)]
            .filter(Boolean)
            .some((v) => (v as string).toLocaleLowerCase().includes(needle))),
    );
  }, [all, q, i18n.language, cities, from, to]);

  const counts = useMemo(() => {
    const c = Object.fromEntries([
      ...FESTIVAL_TYPES.map((k) => [k, 0] as const),
      ['all', searched.length] as const,
    ]) as Record<TypeFilter, number>;
    for (const r of searched) c[festivalTypeKey(r.festival.festival_type)] += 1;
    return c;
  }, [searched]);

  const rows = useMemo(
    () =>
      type === 'all'
        ? searched
        : searched.filter((r) => festivalTypeKey(r.festival.festival_type) === type),
    [searched, type],
  );

  const { onNow, months } = useMemo(() => {
    const now: Row[] = [];
    const byMonth = new Map<string, Row[]>();
    for (const r of rows) {
      if (!r.next) continue;
      if (festivalTiming(r.next).kind === 'now') {
        now.push(r);
        continue;
      }
      const key = monthKey(r.next.start_date);
      const bucket = byMonth.get(key);
      if (bucket) bucket.push(r);
      else byMonth.set(key, [r]);
    }
    return { onNow: now, months: [...byMonth.entries()] };
  }, [rows]);

  const filtered = type !== 'all' || q.trim() !== '' || cities.length > 0 || !!from || !!to;
  const monthLabel = (key: string) =>
    format(new Date(`${key}-15T12:00:00`), 'MMMM yyyy', { locale });
  const monthShort = (key: string) => format(new Date(`${key}-15T12:00:00`), 'MMM', { locale });

  return (
    <>
      <PageContainer as="header" flush className="py-4 md:py-8">
        <EventsDirectoryNav active="festivals" />
        <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] md:items-end md:gap-12">
          <div className="min-w-0">
            <h1 className="text-balance break-words font-display text-6xl leading-none tracking-tight md:text-8xl rtl:font-sans rtl:font-bold">
              {t('festivals.title', 'Festivals and Prides')}
            </h1>
            <p className="mt-4 max-w-reading text-base text-muted-foreground md:text-body-lg">
              {t(
                'festivals.directoryIntro',
                'Prides, festivals and weekends worldwide. Check dates and programmes, save events and add them to your trip.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-4 text-13 font-bold md:justify-end">
            <LocalizedLink
              to="/cities"
              className="inline-flex items-center gap-2 no-underline hover:underline"
            >
              <MapPin size={16} aria-hidden />
              {t('festivals.exploreCities', 'City guides')}
              <ArrowRight size={14} aria-hidden />
            </LocalizedLink>
            <LocalizedLink
              to="/submit/event"
              className="inline-flex items-center gap-2 no-underline hover:underline"
            >
              <Calendar size={16} aria-hidden />
              {t('pages.events.submitEvent', 'Add an event')}
            </LocalizedLink>
          </div>
        </div>
        <PublicPagePhoto slug="festivals" />
      </PageContainer>

      {/* ---- Control band: search, type, month strip ----------------------- */}
      <div className={cn('sticky z-20 rounded-container sticky-glass', STICKY_UNDER_HEADER)}>
        <PageContainer flush className="flex flex-col gap-2 py-2">
          <div className="grid gap-2 rounded-container border border-border-hairline bg-card p-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="relative min-w-0">
              <Search
                size={16}
                aria-hidden
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={q}
                onChange={(e) => setParam('q', e.target.value || null)}
                placeholder={t('festivals.searchPlaceholder', 'Festival, city or country')}
                aria-label={t('festivals.searchLabel', 'Search festivals')}
                className="h-11 border-transparent bg-transparent text-foreground placeholder:text-muted-foreground pl-10 shadow-none focus:bg-background"
              />
            </div>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={t('festivals.editionStatus', 'Edition dates')}
            >
              <FilterChip
                active={!unannounced}
                onClick={() => setParam('status', null)}
                label={t('festivals.upcoming', 'Upcoming')}
              />
              <FilterChip
                active={unannounced}
                onClick={() => setParam('status', 'unannounced')}
                label={t('festivals.datesUnannounced', 'Dates unannounced')}
              />
            </div>
            <details
              className="group/festivals lg:contents"
              open={Boolean(type !== 'all' || cities.length || from || to) || undefined}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-element px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                {t('pages.events.filters', 'Filters')}
                <ChevronDown
                  className="h-4 w-4 transition-transform group-open/festivals:rotate-180"
                  aria-hidden
                />
              </summary>
              <div className="col-span-full space-y-4 border-t border-border-hairline p-4">
                <div className="mt-2 flex flex-wrap items-end gap-4">
                  <label className="text-13 font-bold">
                    {t('festivals.cityFilter', 'City')}
                    <Input
                      value={params.get('cities') ?? params.get('city') ?? ''}
                      onChange={(e) => {
                        setParam('cities', e.target.value || null);
                      }}
                      placeholder={t(
                        'festivals.cityPlaceholder',
                        'City, or cities separated by commas',
                      )}
                    />
                  </label>
                  {!unannounced && (
                    <>
                      <label className="text-13 font-bold">
                        {t('festivals.from', 'From')}
                        <Input
                          type="date"
                          value={from ?? ''}
                          onChange={(e) => setParam('from', e.target.value || null)}
                        />
                      </label>
                      <label className="text-13 font-bold">
                        {t('festivals.to', 'To')}
                        <Input
                          type="date"
                          value={to ?? ''}
                          min={from ?? undefined}
                          onChange={(e) => setParam('to', e.target.value || null)}
                        />
                      </label>
                    </>
                  )}
                </div>
                <div
                  role="group"
                  aria-label={t('festivals.filterLabel', 'Type')}
                  className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:pb-0"
                >
                  {(['all', ...FESTIVAL_TYPES] as TypeFilter[]).map((v) => (
                    <FilterChip
                      key={v}
                      active={type === v}
                      disabled={v !== 'all' && counts[v] === 0 && type !== v}
                      onClick={() => setParam('type', v === 'all' ? null : v)}
                      label={
                        <>
                          {typeLabel(v)}
                          <span
                            className={cn(
                              'tabular-nums font-normal',
                              type === v ? 'text-background/70' : 'text-muted-foreground',
                            )}
                          >
                            {counts[v]}
                          </span>
                        </>
                      }
                      className="disabled:opacity-40"
                    />
                  ))}
                </div>
              </div>
            </details>
          </div>

          {months.length > 1 && (
            <nav
              aria-label={t('festivals.monthNav', 'Jump to month')}
              className="-mx-1 flex items-center gap-1 overflow-x-auto px-1"
            >
              {onNow.length > 0 && (
                <a
                  href="#festivals-now"
                  className="shrink-0 rounded-badge px-4 py-2 text-13 font-bold no-underline hover:bg-muted"
                >
                  {t('festivals.onNowShort', 'Now')}
                </a>
              )}
              {months.map(([key, group], i) => {
                const year = key.slice(0, 4);
                const newYear =
                  year !==
                  (i === 0 ? String(new Date().getFullYear()) : months[i - 1][0].slice(0, 4));
                return (
                  <Fragment key={key}>
                    {newYear && (
                      <span
                        aria-hidden
                        className="shrink-0 self-center px-1 text-2xs font-bold uppercase tracking-label text-muted-foreground"
                      >
                        {year}
                      </span>
                    )}
                    <a
                      href={`#festivals-${key}`}
                      aria-label={`${monthLabel(key)}, ${t('festivals.count', { count: group.length })}`}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-element px-4 py-2 text-13 no-underline hover:bg-muted"
                    >
                      <span className="font-bold">{monthShort(key)}</span>
                      <span className="rounded-badge bg-muted px-1.5 text-2xs font-bold tabular-nums text-muted-foreground">
                        {group.length}
                      </span>
                    </a>
                  </Fragment>
                );
              })}
            </nav>
          )}
        </PageContainer>
      </div>

      <PageContainer className="pt-8">
        {isLoading && (
          <div className="flex justify-center py-12">
            <TrackLoader />
          </div>
        )}
        {(isError || undated.isError) && (
          <ErrorState
            message={t('festivals.loadFailed', 'This data could not be loaded right now.')}
            onRetry={() => {
              void refetch();
              void undated.refetch();
            }}
          />
        )}
        {!isLoading && !isError && rows.length > 0 && (
          <div
            className="mb-6 flex flex-wrap items-center justify-between gap-4 text-13"
            role="status"
          >
            <p className="text-muted-foreground">
              {unannounced
                ? t('festivals.undatedSummary', '{{count}} festivals awaiting dates', {
                    count: rows.length,
                  })
                : t('festivals.summary', { count: rows.length })}
              {onNow.length > 0 && ` · ${t('festivals.summaryNow', { count: onNow.length })}`}
            </p>
            {filtered && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setParams(unannounced ? { status: 'unannounced' } : {}, { replace: true })
                }
              >
                <X size={14} aria-hidden />
                {t('festivals.clearFilters', 'Clear filters')}
              </Button>
            )}
          </div>
        )}
        {!isLoading && !undated.isLoading && !isError && !undated.isError && rows.length === 0 && (
          <div className="flex flex-col items-start gap-4 py-8">
            <p className="text-body-lg">
              {filtered
                ? t('festivals.emptyFiltered', 'No festivals match this search.')
                : t('festivals.empty', 'No festivals of this type yet.')}
            </p>
            {filtered && (
              <Button
                variant="outline"
                onClick={() =>
                  setParams(unannounced ? { status: 'unannounced' } : {}, { replace: true })
                }
              >
                <X size={16} aria-hidden />
                {t('festivals.clearFilters', 'Clear filters')}
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-col gap-12">
          {onNow.length > 0 && (
            <FestivalGroup
              id="festivals-now"
              title={t('festivals.onNow', 'On now')}
              count={onNow.length}
              rows={onNow}
              priority
            />
          )}
          {unannounced && rows.length > 0 && (
            <FestivalGroup
              id="festivals-unannounced"
              title={t('festivals.datesUnannounced', 'Dates unannounced')}
              count={rows.length}
              rows={rows}
              datesUnannounced
            />
          )}
          {months.map(([key, group], i) => (
            <FestivalGroup
              key={key}
              id={`festivals-${key}`}
              title={monthLabel(key)}
              count={group.length}
              rows={group}
              priority={onNow.length === 0 && i === 0}
            />
          ))}
        </div>
      </PageContainer>
    </>
  );
}

function FestivalGroup({
  id,
  title,
  count,
  rows,
  priority = false,
  datesUnannounced = false,
}: {
  id: string;
  title: string;
  count: number;
  rows: Row[];
  priority?: boolean;
  datesUnannounced?: boolean;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const visibleRows = expanded ? rows : rows.slice(0, 8);
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-48 md:scroll-mt-40">
      <div className="flex items-baseline gap-4 border-b border-border-hairline pb-2">
        <h2 id={`${id}-h`} className="font-display text-headline leading-tight">
          {title}
        </h2>
        <span className="text-13 text-muted-foreground">{t('festivals.count', { count })}</span>
      </div>
      <ul
        id={`${id}-list`}
        ref={packPhotoGrid}
        className="mt-6 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {visibleRows.map(({ festival, next }, i) => (
          <li key={festival.id} className="min-w-0">
            <FestivalCard
              festival={festival}
              edition={next ?? festival.editions.at(-1) ?? null}
              datesUnannounced={datesUnannounced}
              priority={priority && i < 4}
            />
          </li>
        ))}
      </ul>
      {rows.length > 8 && (
        <Button
          variant="outline"
          className="mt-6"
          aria-expanded={expanded}
          aria-controls={`${id}-list`}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t('festivals.showLess', 'Show fewer festivals')
            : t('festivals.showMonth', 'Show all {{count}} festivals', { count: rows.length })}
        </Button>
      )}
    </section>
  );
}
