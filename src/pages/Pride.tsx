import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { useMemo, useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Download } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { usePrideCalendar } from '@/hooks/usePrideCalendar';
import { PrideTimeline } from '@/components/pride/PrideTimeline';
import { PrideMap } from '@/components/pride/PrideMap';
import { PrideSpotlight } from '@/components/pride/PrideSpotlight';
import { PrideUpNext } from '@/components/pride/PrideUpNext';
import { PrideTrips } from '@/components/pride/PrideTrips';
import { PrideTable } from '@/components/pride/PrideTable';
import {
  PrideFilterRail,
  applyPrideFilters,
  type PrideFilters,
} from '@/components/pride/PrideFilterRail';
import { exportPrideIcs } from '@/utils/prideIcs';
import { usePrideProgrammeIndex } from '@/hooks/usePrideProgrammeIndex';
import { Skeleton } from '@/components/ui/skeleton';
import { PageContainer } from '@/components/layout/PageContainer';

const MIN_YEAR = 2024;
const MAX_YEAR = 2028;

function parseYear(input: string | undefined): number {
  const n = Number(input);
  if (!Number.isFinite(n) || n < MIN_YEAR || n > MAX_YEAR) return new Date().getUTCFullYear();
  return n;
}

const EMPTY_FILTERS: PrideFilters = {
  months: [],
  continents: [],
  countries: [],
  featuredOnly: false,
  verifiedOnly: false,
  query: '',
};

function filtersFromParams(params: URLSearchParams): PrideFilters {
  return {
    months: (params.get('m') ?? '')
      .split(',')
      .filter(Boolean)
      .map(Number)
      .filter((n) => n >= 0 && n < 12),
    continents: (params.get('r') ?? '').split(',').filter(Boolean),
    countries: (params.get('c') ?? '').split(',').filter(Boolean),
    featuredOnly: params.get('f') === '1',
    verifiedOnly: params.get('v') === '1',
    query: params.get('q') ?? '',
  };
}

function filtersToParams(filters: PrideFilters): Record<string, string> {
  const out: Record<string, string> = {};
  if (filters.months.length) out.m = filters.months.join(',');
  if (filters.continents.length) out.r = filters.continents.join(',');
  if (filters.countries.length) out.c = filters.countries.join(',');
  if (filters.featuredOnly) out.f = '1';
  if (filters.verifiedOnly) out.v = '1';
  if (filters.query) out.q = filters.query;
  return out;
}

export default function PridePage() {
  const { t } = useTranslation();
  const { year: yearParam } = useParams<{ year?: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const currentYear = new Date().getUTCFullYear();
  const year = yearParam ? parseYear(yearParam) : currentYear;

  const [filters, setFilters] = useState<PrideFilters>(() => filtersFromParams(searchParams));
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Sync filter state → URL
  useEffect(() => {
    setSearchParams(filtersToParams(filters), { replace: true });
  }, [filters, setSearchParams]);

  const { data: events = [], isLoading } = usePrideCalendar({ year });

  const filtered = useMemo(() => applyPrideFilters(events, filters), [events, filters]);
  const hasFilters = Object.keys(filtersToParams(filters)).length > 0;
  const upcoming = !isLoading && (
    <PrideUpNext events={filtered} selectedId={selectedId} onSelect={setSelectedId} limit={4} />
  );

  // Shared with PrideTable via react-query's cache (same key), so the .ics
  // export ships the parade / festival / week breakdown without a second fetch.
  const { data: programmeByParent } = usePrideProgrammeIndex(
    useMemo(() => filtered.map((e) => e.id), [filtered]),
  );

  const summary = useMemo(
    () => ({
      total: filtered.length,
      countries: new Set(filtered.map((e) => e.country).filter(Boolean)).size,
      cities: new Set(filtered.map((e) => e.city).filter(Boolean)).size,
    }),
    [filtered],
  );

  const selectedEvent = useMemo(
    () => (selectedId ? (filtered.find((e) => e.id === selectedId) ?? null) : null),
    [selectedId, filtered],
  );

  const changeYear = (delta: number) => {
    const next = year + delta;
    if (next < MIN_YEAR || next > MAX_YEAR) return;
    navigate(`/pride/${next}${searchParams.toString() ? '?' + searchParams.toString() : ''}`);
  };

  useEffect(() => {
    document.title = `${t('pride.eyebrow')} ${year} · Queer Guide`;
  }, [year, t]);

  return (
    <PageContainer>
      {/* Hero */}
      <header className="mb-8 lg:mb-12 flex flex-col gap-4">
        <div className="flex items-center gap-2 text-xs2 uppercase tracking-wider text-foreground/60">
          {t('pride.eyebrow')}
        </div>
        <div className="flex flex-wrap items-end gap-4 justify-between">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => changeYear(-1)}
              disabled={year <= MIN_YEAR}
              aria-label={t('pride.previousYear')}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <h1 className="text-display lg:text-hero font-medium leading-none tabular-nums">
              {year}
            </h1>
            <Button
              variant="outline"
              size="icon"
              onClick={() => changeYear(1)}
              disabled={year >= MAX_YEAR}
              aria-label={t('pride.nextYear')}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <Button
            variant="outline"
            onClick={() => exportPrideIcs(filtered, year, programmeByParent)}
            disabled={filtered.length === 0}
          >
            <Download className="size-4 mr-1.5" />
            {t('pride.export')}
          </Button>
        </div>
        <p className="text-body-lg text-foreground/70">
          {isLoading
            ? t('pride.loading')
            : t('pride.summary', {
                count: summary.total,
                countries: summary.countries,
                cities: summary.cities,
              })}
        </p>
      </header>

      <PublicPagePhoto slug="pride" />

      {!hasFilters && upcoming && <div className="mb-6">{upcoming}</div>}

      {/* Filters above the timeline */}
      <div className="mb-6">
        <PrideFilterRail filters={filters} setFilters={setFilters} events={events} />
      </div>

      <div className="space-y-12 min-w-0">
        {/* Timeline */}
        <section aria-labelledby="timeline-heading">
          <h2 id="timeline-heading" className="sr-only">
            {t('pride.timeline.srTitle')}
          </h2>
          {isLoading ? (
            <Skeleton className="h-40 w-full rounded-container" />
          ) : (
            <PrideTimeline
              events={filtered}
              year={year}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          )}
        </section>

        {/* Selected event spotlight */}
        {selectedEvent && (
          <section aria-labelledby="spotlight-title">
            <PrideSpotlight
              event={selectedEvent}
              onDismiss={() => setSelectedId(null)}
              onOpenMap={() => {
                document
                  .getElementById('map-heading')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
          </section>
        )}

        {hasFilters && upcoming}

        {/* Map */}
        <section aria-labelledby="map-heading">
          <h2 id="map-heading" className="text-title font-medium mb-4">
            {t('pride.map.title')}
          </h2>
          {isLoading ? (
            <Skeleton className="h-[480px] w-full rounded-container" />
          ) : (
            <PrideMap events={filtered} selectedId={selectedId} onSelect={setSelectedId} />
          )}
        </section>

        {/* Pride trip ideas */}
        {!isLoading && (
          <PrideTrips events={filtered} selectedId={selectedId} onSelect={setSelectedId} />
        )}

        {/* All prides — sortable table */}
        {!isLoading && (
          <PrideTable events={filtered} selectedId={selectedId} onSelect={setSelectedId} />
        )}

        {!isLoading && filtered.length === 0 && (
          <div className="rounded-container p-12 text-center bg-surface-container">
            <p className="text-foreground/70">{t('pride.noMatches')}</p>
            <Button variant="outline" onClick={() => setFilters(EMPTY_FILTERS)} className="mt-4">
              {t('pride.clearFilters')}
            </Button>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
