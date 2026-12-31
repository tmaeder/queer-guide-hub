import { EventsDirectoryNav } from '@/components/events/EventsDirectoryNav';
import { HUB_META } from '@/lib/seoMeta';
import { lazy, Suspense, useMemo, useState } from 'react';
import { dedupeCitiesByNormalized } from '@/utils/dateRange';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { EventsHeroSpotlight } from '@/components/events/EventsHeroSpotlight';
import { useIsMobile } from '@/hooks/use-mobile';
import { SmartEmptyState } from '@/components/events/SmartEmptyState';
import { CoverageNote } from '@/components/intent/CoverageNote';
import { useEventWindowCounts } from '@/hooks/useEventWindowCounts';
import { updateEventAttendance, useEventsFeed } from '@/hooks/useEvents';
import { useEventFilters } from '@/hooks/useEventFilters';
import { useMeta } from '@/hooks/useMeta';
import { LoadingRegion } from '@/components/ui/loading-region';
import { SkeletonCard } from '@/components/ui/skeleton';
import { EventsTimelineView } from '@/components/events/EventsTimelineView';
// Lazy: keeps the maplibre chunk off the default grid/timeline views
const EventsMapView = lazy(() =>
  import('@/components/events/EventsMapView').then((m) => ({ default: m.EventsMapView })),
);
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { selectDiscoveryEvent } from '@/lib/discoveryEvent';
import { LoadMore } from '@/components/transit/LoadMore';
import { GuidesRail } from '@/components/guides/GuidesRail';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Calendar } from '@/components/icons';
import type { Database } from '@/integrations/supabase/types';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from 'react-i18next';
import { EventActiveFilters } from '@/components/events/EventActiveFilters';
import { ObservanceFacet } from '@/components/events/ObservanceFacet';
import { useObservancesIndex } from '@/hooks/useObservanceIndex';
import { EventsControlBar } from '@/components/events/EventsControlBar';
import { EventsFilterSheet } from '@/components/events/EventsFilterSheet';
import { EventsResultHeader } from '@/components/events/EventsResultHeader';
import { EventGridView } from '@/components/events/EventGridView';
import { PageContainer, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { cn } from '@/lib/utils';

type Event = Database['public']['Tables']['events']['Row'];

const Events = () => {
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const f = useEventFilters();
  // Re-run the list (Enter, Apply, retry, RSVP refresh): commit a pending
  // search if there is one, else refetch the same request.
  const { events, loading, settled, error, hasMore, datasetTotal, loadMore, loadingMore, refetch } =
    useEventsFeed(f.request);
  const rerun = () => {
    if (!f.commitSearch()) refetch();
  };
  const availableCities = useMemo(
    () => dedupeCitiesByNormalized(events.map((event) => event.city).filter(Boolean) as string[]),
    [events],
  );
  // A new request replaces the list; LoadMore resets its auto-load budget on it.
  const listKey = JSON.stringify(f.request);
  // Never populated: the old hook did not return a filtered total either, so
  // the result count falls back to the rows on screen. Kept as an explicit
  // undefined until a header needs the real number.
  const totalCount: number | undefined = undefined;
  const { user } = useAuth();
  const { toast } = useToast();

  useMeta({
    ...HUB_META['/events'],
    canonicalPath: '/events',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'LGBTQ+ Events',
      description: 'LGBTQ+ community events worldwide.',
      url: 'https://queer.guide/events',
      isPartOf: { '@type': 'WebSite', name: 'Queer Guide', url: 'https://queer.guide' },
    },
  });

  // Scoped to the city filter when exactly one is selected, so the chip counts
  // describe the set the reader is actually looking at rather than the globe.
  const { data: windowCounts } = useEventWindowCounts(f.cities.length === 1 ? f.cities[0] : null);

  // A city picked automatically from the visitor's IP that has no upcoming
  // events is dropped for every city, during render so the empty list and its
  // "0 events near" header never paint. Whichever answer arrives first decides:
  // the city's upcoming count, or an empty first page. PageSpeed runs from
  // Council Bluffs, Iowa, and this is what it kept landing on.
  const autoCityIsEmpty =
    f.isAutoCityOnly && (windowCounts?.upcoming === 0 || (settled && events.length === 0));
  if (autoCityIsEmpty) f.fallBackToWorldwide();

  const [_selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [openedAt] = useState(Date.now);
  // Latches once the first page of results has rendered (see ObservanceFacet).
  // Not on an empty automatic city's page: that list is being replaced by every
  // city, and latching there showed the facet under the loading skeleton, from
  // where it jumped up 2000px when the results replaced it (CLS 0.082).
  const [listShown, setListShown] = useState(false);
  if (!loading && !autoCityIsEmpty && !listShown) setListShown(true);
  // Start the facet's query with the page, not when the facet mounts (after
  // the list): otherwise its answer always lands after the results and
  // pushes them down. The facet reads the same cached query.
  useObservancesIndex();
  const isMobile = useIsMobile();
  const spotlight =
    f.isDefaultBrowse && !loading && !error ? selectDiscoveryEvent(events, openedAt) : undefined;
  const coverage = typeof windowCounts?.upcoming === 'number' && (
    <CoverageNote>
      {windowCounts.upcoming === 0
        ? 'We have no upcoming events listed. That means we have no record — not that nothing is happening.'
        : `${windowCounts.upcoming.toLocaleString()} upcoming events listed${
            typeof windowCounts['next-7-days'] === 'number'
              ? `, ${windowCounts['next-7-days']} of them in the next 7 days`
              : ''
          }. Listings come from organisers and submissions, so a quiet week here is a gap in our coverage rather than a quiet scene.`}
    </CoverageNote>
  );

  const handleAttendanceUpdate = async (
    eventId: string,
    status: 'going' | 'interested' | 'not_going',
  ) => {
    if (!user) {
      toast({
        title: t('pages.events.signInRequired', 'Sign in required'),
        description: t('pages.events.signInRsvp', 'Please sign in to RSVP to events.'),
        variant: 'destructive',
      });
      return;
    }
    const { error } = await updateEventAttendance(eventId, status);
    if (error) {
      toast({
        title: 'Error',
        description: error,
        variant: 'destructive',
      });
    } else {
      toast({
        title: t('pages.events.rsvpUpdated', 'RSVP Updated'),
        description: `You're now marked as ${status} for this event.`,
      });
      // Refresh to show updated attendance. Through the filter handler, not a
      // bare fetchEvents({}) — that reran page 1 UNFILTERED, so RSVPing to an
      // event dropped the reader's filters and replaced the list.
      rerun();
    }
  };
  const handleViewDetails = (event: Event) => {
    setSelectedEvent(event);
  };

  return (
    <div className="min-h-screen">
      <PageContainer flush className="pt-4 md:pt-8">
        <EventsDirectoryNav active="events" />
      </PageContainer>
      <PageContainer
        as="header"
        flush
        className="grid items-center gap-4 py-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8 md:py-8"
      >
        <h1 className="min-w-0 break-words font-display text-6xl leading-none tracking-tight md:text-8xl rtl:font-sans rtl:font-bold">
          {t('pages.events.title', 'Events.')}
        </h1>
        {/* Beside the title from md up. On a phone the header is a single column, so
            a spotlight that arrives with the events grew it by ~170px and pushed the
            filters and results down (mobile CLS 0.126); there it sits at the top of
            the results instead, where the loading skeleton already holds the space.
            One instance only, so its priority image is never fetched twice. */}
        {spotlight && !isMobile && <EventsHeroSpotlight event={spotlight} />}
      </PageContainer>
      {/* ---- Control band ---------------------------------------------------
       *
       *  ONE band, full-bleed and sticky, holding everything that was previously
       *  a 352px `bg-card` filter block PLUS a 175px sticky result bar stacked
       *  under it. Same shape /cities and /marketplace already use.
       *
       *  It renders unconditionally — the old result bar was gated on
       *  `!loading && !error`, so the search field and every control vanished
       *  during a refetch and the page jumped by the bar's height each time. */}
      <div className={cn('sticky z-20 rounded-container sticky-glass', STICKY_UNDER_HEADER)}>
        <PageContainer flush className="py-2">
          <EventsControlBar
            search={f.search}
            onSearchChange={f.setSearch}
            onSearchSubmit={rerun}
            activePreset={f.activePreset}
            /* Counts are passed so a window that would return nothing is
               disabled and labelled rather than left as a clickable promise;
               see the note in useEventWindowCounts. */
            onPresetSelect={f.handlePresetSelect}
            presetCounts={windowCounts}
            showPast={f.showPast}
            onToggleShowPast={() => f.setShowPast(!f.showPast)}
            sheetFilterCount={f.sheetFilterCount}
            onOpenFilters={() => f.setShowFilters(true)}
            filtersOpen={f.showFilters}
          />
        </PageContainer>
      </div>

      <EventsFilterSheet
        open={f.showFilters}
        onOpenChange={f.setShowFilters}
        resultCount={totalCount ?? events.length}
        availableCities={availableCities}
        cities={f.cities}
        setCities={f.setCities}
        eventTypes={f.eventTypes}
        setEventTypes={f.setEventTypes}
        startDate={f.startDate}
        setStartDate={f.setStartDate}
        endDate={f.endDate}
        setEndDate={f.setEndDate}
        selectedTags={f.selectedTags}
        setSelectedTags={f.setSelectedTags}
        accAttrOptions={f.accAttrOptions}
        accessibilityAttrs={f.accessibilityAttrs}
        setAccessibilityAttrs={f.setAccessibilityAttrs}
        tgOptions={f.tgOptions}
        targetGroupsFilter={f.targetGroupsFilter}
        setTargetGroupsFilter={f.setTargetGroupsFilter}
        languages={f.languages}
        setLanguages={f.setLanguages}
        ageRestriction={f.ageRestriction}
        setAgeRestriction={f.setAgeRestriction}
        hasActiveFilters={f.hasActiveFilters}
        onApply={rerun}
        onClear={f.clearFilters}
      />

      <PageContainer>
        {/* Active filters sit BELOW the band, not inside it. They are unbounded
            — one chip per set dimension — and everything in the band above is
            paid for on every screen of results for the whole session. */}
        {/* An automatic city alone gets no chip row: the header already names
            it and offers "Show worldwide", and the row would disappear above
            the results whenever that city turns out to be empty. */}
        {f.hasActiveFilters && !f.isAutoCityOnly && (
          <div className="mb-4">
            <EventActiveFilters
              search={f.search}
              cities={f.cities}
              eventTypes={f.eventTypes}
              startDate={f.startDate}
              endDate={f.endDate}
              nearMe={f.nearMe}
              showPast={f.showPast}
              isFree={f.isFree}
              featuredOnly={f.featuredOnly}
              ageRestriction={f.ageRestriction}
              selectedTags={f.selectedTags}
              autoLocationLabel={f.autoLocationLabel}
              activePreset={f.activePreset}
              setSearch={f.setSearch}
              setCities={f.setCities}
              setAutoLocationLabel={f.setAutoLocationLabel}
              setEventTypes={f.setEventTypes}
              setStartDate={f.setStartDate}
              setEndDate={f.setEndDate}
              setNearMe={f.setNearMe}
              setShowPast={f.setShowPast}
              setIsFree={f.setIsFree}
              setFeaturedOnly={f.setFeaturedOnly}
              setActivePreset={f.setActivePreset}
              setAgeRestriction={f.setAgeRestriction}
              setSelectedTags={f.setSelectedTags}
            />
          </div>
        )}

        {/* Only once loading is done: while it runs `events` is empty too, and
            the note appeared and then vanished above the results (CLS). */}
        {!loading && events.length === 0 && coverage}

        {/* Count + sort + view mode. Was a sticky 175px bar; see the note in
            EventsResultHeader for why none of the three earns that. */}
        {!error && (
          <EventsResultHeader
            eventsCount={events.length}
            totalCount={totalCount}
            autoLocationLabel={f.autoLocationLabel}
            emptyAutoCity={f.worldwideBecauseEmpty}
            reserveNoteLines={f.isAutoCityOnly || !!f.worldwideBecauseEmpty}
            cities={f.cities}
            onShowWorldwide={() => {
              f.setCities([]);
              f.setAutoLocationLabel(null);
            }}
            sort={f.sort}
            onSortChange={f.setSort}
            userLocation={f.userLocation}
            nearMe={f.nearMe}
            viewMode={f.viewMode}
            onViewModeChange={f.setViewMode}
          />
        )}

        {/* Status region for screen readers */}
        {!loading && (
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {error
              ? error
              : t('pages.events.resultCount', '{{count}} events found', { count: events.length })}
          </div>
        )}

        {/* Error State */}
        {/* Retry re-runs the CURRENT filter set. A bare `fetchEvents()` here
            retried with no filters at all, so recovering from an error quietly
            swapped the reader's filtered list for an unfiltered one. */}
        {error && !loading && <ErrorState message={error} onRetry={rerun} />}

        {/* Loading State */}
        {loading && (
          <LoadingRegion
            onRetry={rerun}
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
          >
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </LoadingRegion>
        )}

        {/* Empty State */}
        {!loading &&
          !error &&
          events.length === 0 &&
          (datasetTotal === 0 || (datasetTotal === null && !f.hasActiveFilters) ? (
            <EmptyState
              icon={Calendar}
              variant="empty"
              title={t('pages.events.emptyDataset.title', 'No events yet')}
              description={t(
                'pages.events.emptyDataset.body',
                "We haven't added any events here yet. Help us grow the guide by submitting one.",
              )}
              primaryAction={{
                label: t('pages.events.submitAnEvent', 'Submit an Event'),
                onClick: () => navigate('/submit/event'),
              }}
            />
          ) : f.showPast ? (
            <EmptyState
              icon={Calendar}
              variant="filtered"
              title={t('pages.events.noPastEvents', 'No past events found')}
              description={t(
                'pages.events.noPastEventsDesc',
                'No past events match these filters. Turn off the toggle to see upcoming events.',
              )}
              primaryAction={{
                label: t('pages.events.submitAnEvent', 'Submit an Event'),
                onClick: () => navigate('/submit/event'),
              }}
              secondaryAction={
                f.hasActiveFilters
                  ? {
                      label: t('pages.events.clearFiltersLabel', 'Clear Filters'),
                      onClick: f.clearFilters,
                      variant: 'outline',
                    }
                  : undefined
              }
            />
          ) : (
            <SmartEmptyState
              city={f.cities[0] || undefined}
              dateRange={
                f.startDate && f.endDate
                  ? { start: f.startDate.toISOString(), end: f.endDate.toISOString() }
                  : undefined
              }
              hasActiveFilters={!!f.hasActiveFilters}
              onClearFilters={f.clearFilters}
              onClearCity={
                f.cities.length > 0
                  ? () => {
                      f.setCities([]);
                      f.setAutoLocationLabel(null);
                    }
                  : undefined
              }
              onClearDate={
                f.startDate || f.endDate
                  ? () => {
                      f.setStartDate(undefined);
                      f.setEndDate(undefined);
                      rerun();
                    }
                  : undefined
              }
            />
          ))}

        {spotlight && isMobile && (
          <div className="mb-6">
            <EventsHeroSpotlight event={spotlight} />
          </div>
        )}

        {/* The awareness-day chips come from their own query. Rendered at the
            top of the page they arrived while the skeleton was up and pushed
            everything down 60px (phone CLS 0.034). They now appear only once
            the first results have replaced the skeleton, directly above the
            grid they filter (below the phone spotlight), so a late arrival
            moves only the grid, which starts below a phone's fold. The latch
            keeps them in place while a chip's own refetch runs. */}
        {listShown && <ObservanceFacet value={f.observance} onChange={f.setObservance} />}

        {/* Event Content */}
        {!loading && events.length > 0 && f.viewMode === 'grid' && (
          <EventGridView
            events={events}
            onViewDetails={handleViewDetails}
            onUpdateAttendance={user ? handleAttendanceUpdate : undefined}
          />
        )}
        {f.viewMode === 'timeline' && (
          <EventsTimelineView
            events={events}
            onEventSelect={handleViewDetails}
            onViewportChange={f.setTimelineViewport}
            loading={loading}
            onRsvp={user ? handleAttendanceUpdate : undefined}
            enableSaveToTrip={!!user}
          />
        )}
        {!loading && events.length > 0 && f.viewMode === 'map' && (
          <Suspense
            fallback={<div className="h-[640px] w-full rounded-container bg-muted animate-pulse" />}
          >
            <EventsMapView events={events} height={640} />
          </Suspense>
        )}

        {/* This page was hard-capped at ONE page of results.
         *
         *  The button was gated on `autoLoadedCount >= 50`, and the only write
         *  to that counter anywhere in the app — besides five resets in
         *  useEventFilters — was the `setAutoLoadedCount(0)` inside this very
         *  onClick. Nothing incremented it, and /events had no
         *  IntersectionObserver either, so the gate could never open and the
         *  button could never render. The `>= 50` shape was copied from a page
         *  that DOES auto-load; here only the gate arrived. */}
        {events.length > 0 && (
          <LoadMore
            hasMore={hasMore}
            loading={loadingMore}
            resetKey={listKey}
            // The next page of the request that built this list, never a fresh
            // filter set: appending page 2 of a different query is how an
            // unfiltered page once landed under a filtered page 1.
            onLoadMore={loadMore}
          />
        )}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <LocalizedLink
            to="/submit/event"
            className="inline-flex min-h-11 items-center rounded-element text-sm font-bold underline underline-offset-4"
          >
            {t('pages.events.submitEvent', 'Add an event')}
          </LocalizedLink>
        </div>
        {events.length > 0 && coverage}

        {/* Editorial cross-links go AFTER the events, not before them.
         *
         *  This rail used to sit between the hero and the filters — the comment
         *  above the filter block still called that block "first interactive
         *  surface after hero", which had not been true for some time. Measured
         *  on prod at 390x844: the rail was 527px, and the first event card sat
         *  1,789px down — 2.12 viewport heights of hero, guides, filters and
         *  result header before a single event. On a page whose entire job is
         *  events, editorial about events outranked the events.
         *
         *  Same placement `/cities` uses for its tail cards. */}
        <GuidesRail
          title={t('guides.rail.titleWorldwide', 'Guides from everywhere')}
          filters={{ entityType: 'event', limit: 6 }}
          // Load-bearing: the shop hub dropped its buying-guides rail, so this
          // is the guaranteed desktop path into /guides (e2e/guides.spec.ts).
          alwaysRender
        />
      </PageContainer>
    </div>
  );
};
export default Events;
