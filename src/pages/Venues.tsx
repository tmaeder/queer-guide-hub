import { HUB_META } from '@/lib/seoMeta';
// Cache-poisoning rotation (2026-08-06). During a deploy-propagation window
// Cloudflare cached the SPA shell HTML under this chunk's URL, keyed to the
// CORS variant that `<link rel="modulepreload" crossorigin>` requests — so
// every real browser got text/html for it while plain curl got clean JS. The
// chunk is lazily imported, so it is absent from the shell's preload list and
// scripts/smoke-pages.sh never purged it; `purge_everything` did not evict it
// either. A hashed URL that cannot be purged can only be escaped by changing
// its bytes, which is what this comment does. Do not remove it to "tidy up" —
// deleting it re-emits the poisoned hash.
import { Suspense, useState, useEffect, useMemo, useCallback } from 'react';
import { lazyRetry } from '@/utils/lazyRetry';
import { DeferredSection } from '@/components/home/DeferredSection';
import { AnimatePresence, motion } from 'motion/react';
import { useSearchParams } from 'react-router';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import {
  useVenuesFeed,
  type VenueFilters as VenueQueryFilters,
  type VenuesFeedRequest,
} from '@/hooks/useVenues';
import { useRecentVenues } from '@/hooks/useRecentVenues';
import { useMeta } from '@/hooks/useMeta';
import { useAuth } from '@/hooks/useAuth';
import { useDiscoveryProfile } from '@/hooks/useVenuesV2Data';
import { VenueCard } from '@/components/venues/VenueCard';
import { VenueFilters } from '@/components/venues/VenueFilters';
import { PreferenceChips } from '@/components/preferences/PreferenceChips';
import {
  usePreferenceChips,
  accessibilitySlugsFromChips,
  tagsFromChips,
} from '@/hooks/usePreferenceChips';
import { VenuesHero } from '@/components/venues/VenuesHero';
import { QuickFilters, type QuickFiltersValue } from '@/components/venues/QuickFilters';
import { VenuesPersonalStrip } from '@/components/venues/VenuesPersonalStrip';
import { VenuesRails } from '@/components/venues/VenuesRails';
import { GuidesRail } from '@/components/guides/GuidesRail';
import { LeaderboardWidget } from '@/components/venues/LeaderboardWidget';
import { AchievementToast } from '@/components/venues/AchievementToast';
import type { MapShellFilters } from '@/components/map/MapShell.types';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { LoadingRegion } from '@/components/ui/loading-region';
import { SkeletonCard } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { LoadMore } from '@/components/transit/LoadMore';
import { MapPin, Grid, Map } from '@/components/icons';
import type { Database } from '@/integrations/supabase/types';
import { VirtualizedGrid } from '@/components/ui/VirtualizedGrid';
import { useGridColumns } from '@/components/ui/useGridColumns';
import { cn } from '@/lib/utils';
import { getVenueVisual } from '@/lib/venueVisual';
import { venueClosureLabel } from '@/lib/venueClosureLabel';
import { useTranslation } from 'react-i18next';
import { VENUES_V2_ENABLED } from '@/lib/featureFlags';
import { PageContainer, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { useMotionTokens } from '@/lib/motion';

// The map view pulls in maplibre (~315 KB); the default grid view must not.
const MapShell = lazyRetry(() => import('@/components/map/MapShell'));

type Venue = Database['public']['Tables']['venues']['Row'];

const splitKey = (key: string): string[] => (key ? key.split(',') : []);

const VALID_SORTS = new Set([
  'relevance',
  'featured',
  'nearest',
  'name',
  'category',
  'city',
  'created_at',
]);
const VALID_VIEWS = new Set(['grid', 'map']);

const Venues = () => {
  const { tweens } = useMotionTokens();
  const { t, i18n } = useTranslation();
  const navigate = useLocalizedNavigate();
  const { user } = useAuth();

  useMeta({
    ...HUB_META['/venues'],
    canonicalPath: '/venues',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Queer-Friendly Venues',
      description: 'Queer-friendly venues, businesses, and organizations worldwide.',
      url: 'https://queer.guide/venues',
      isPartOf: { '@type': 'WebSite', name: 'Queer Guide', url: 'https://queer.guide' },
    },
  });
  const [_selectedVenue, setSelectedVenue] = useState<Venue | null>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const urlSearch = searchParams.get('q') ?? '';
  const urlCategory = searchParams.get('category') ?? '';
  const urlCity = searchParams.get('city') ?? '';
  // List params are reduced to a normalized string key, and the arrays are
  // memoized on that key, so their identity only changes when the list does.
  const listKey = (key: string): string =>
    (searchParams.get(key) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(',');
  const urlTagsKey = listKey('tags');
  const urlAmenitiesKey = listKey('amenities');
  const urlServicesKey = listKey('services');
  const urlAccessibilityKey = listKey('accessibility');
  const urlTargetGroupsKey = listKey('groups');
  const urlTags = useMemo(() => splitKey(urlTagsKey), [urlTagsKey]);
  const urlAmenities = useMemo(() => splitKey(urlAmenitiesKey), [urlAmenitiesKey]);
  const urlServices = useMemo(() => splitKey(urlServicesKey), [urlServicesKey]);
  const urlAccessibility = useMemo(() => splitKey(urlAccessibilityKey), [urlAccessibilityKey]);
  const urlTargetGroups = useMemo(() => splitKey(urlTargetGroupsKey), [urlTargetGroupsKey]);
  const urlOpenNow = searchParams.get('openNow') === '1';
  const urlPrice = searchParams.get('price') ? Number(searchParams.get('price')) : null;
  const urlRadius = searchParams.get('radius') ? Number(searchParams.get('radius')) : null;
  const rawSort = searchParams.get('sort') ?? (VENUES_V2_ENABLED ? 'relevance' : 'featured');
  const sortBy = VALID_SORTS.has(rawSort) ? rawSort : 'featured';
  const rawView = searchParams.get('view') ?? 'grid';
  const viewMode: 'grid' | 'map' = VALID_VIEWS.has(rawView) ? (rawView as 'grid' | 'map') : 'grid';

  // Geolocation only when the visitor asks for "near me" — never prompted on load.
  // Near me is the one filter the URL does not carry; it holds until toggled off.
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [nearMe, setNearMe] = useState(false);
  useEffect(() => {
    if (!VENUES_V2_ENABLED || !nearMe || userLocation) return;
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setUserLocation({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  }, [nearMe, userLocation]);

  // Primary city from discovery_profile (used for leaderboard widget + Top-in-city rail).
  const { data: discoveryProfile } = useDiscoveryProfile();
  const primaryCity = {
    id: discoveryProfile?.primary_city_id ?? null,
    name: discoveryProfile?.primary_city_name ?? null,
  };

  const buildFiltersFromUrl = useCallback((): Record<string, unknown> => {
    const f: Record<string, unknown> = {};
    if (urlSearch) f.search = urlSearch;
    if (urlCategory) f.category = urlCategory;
    if (urlCity) f.city = urlCity;
    if (urlTags.length) f.tags = urlTags;
    if (urlAmenities.length) f.amenities = urlAmenities;
    if (urlServices.length) f.services = urlServices;
    if (urlAccessibility.length) f.accessibilityAttributes = urlAccessibility;
    if (urlTargetGroups.length) f.targetGroups = urlTargetGroups;
    if (urlOpenNow) f.openNow = true;
    if (urlPrice) f.priceLevel = urlPrice;
    if (urlRadius) f.radiusKm = urlRadius;
    return f;
  }, [
    urlSearch,
    urlCategory,
    urlCity,
    urlTags,
    urlAmenities,
    urlServices,
    urlAccessibility,
    urlTargetGroups,
    urlOpenNow,
    urlPrice,
    urlRadius,
  ]);

  /** The page's own search + category, handed to the map as a one-way
   *  contribution (MapShell never writes these back to the URL — this page
   *  owns its query string). */
  const mapFilters = useMemo<MapShellFilters>(() => {
    const f: MapShellFilters = {};
    if (urlSearch) f.search = urlSearch;
    if (urlCategory) f.category = urlCategory;
    return f;
  }, [urlSearch, urlCategory]);

  // Traveling preference chips — saved accessibility needs apply by default,
  // interest vibes are opt-in per session. Contributions merge into every
  // fetch but stay OUT of currentFilters and the URL (accessibility needs are
  // private; a shared link must not carry them).
  const {
    chips: prefChips,
    toggle: togglePrefChip,
    forget: forgetPrefChip,
  } = usePreferenceChips(['accessibility', 'interest']);
  const chipAccessibilityKey = accessibilitySlugsFromChips(prefChips).join(',');
  const chipTagsKey = tagsFromChips(prefChips).join(',');
  const chipAccessibility = useMemo(() => splitKey(chipAccessibilityKey), [chipAccessibilityKey]);
  const chipTags = useMemo(() => splitKey(chipTagsKey), [chipTagsKey]);
  const chipKey = [chipAccessibilityKey, chipTagsKey].filter(Boolean).join(',');
  const mergeChipFilters = useCallback(
    (f: Record<string, unknown>): Record<string, unknown> => {
      const out = { ...f };
      if (chipAccessibility.length) {
        const manual = Array.isArray(out.accessibilityAttributes)
          ? (out.accessibilityAttributes as string[])
          : [];
        out.accessibilityAttributes = [...new Set([...manual, ...chipAccessibility])];
      }
      if (chipTags.length) {
        const manual = Array.isArray(out.tags) ? (out.tags as string[]) : [];
        out.tags = [...new Set([...manual, ...chipTags])];
      }
      return out;
    },
    [chipAccessibility, chipTags],
  );
  const PAGE_SIZE = 24;

  /** Filters in force: the URL's, plus where the visitor is (for ranking) and
   *  near me. Derived, not stored — the URL is the source of truth. */
  const currentFilters = useMemo<Record<string, unknown>>(() => {
    const f: Record<string, unknown> = { ...buildFiltersFromUrl() };
    if (userLocation) f.userLocation = userLocation;
    if (nearMe) f.nearMe = true;
    return f;
  }, [buildFiltersFromUrl, userLocation, nearMe]);

  /** The list request. Saved accessibility/interest chips merge in here and
   *  stay out of the URL. */
  const feedRequest = useMemo<VenuesFeedRequest>(
    () => ({
      filters: mergeChipFilters(currentFilters) as VenueQueryFilters,
      paged: true,
      pageSize: PAGE_SIZE,
      sort: sortBy,
      useRanking: VENUES_V2_ENABLED,
      userId: user?.id ?? null,
    }),
    [currentFilters, mergeChipFilters, sortBy, user?.id],
  );
  const {
    venues,
    loading,
    error,
    hasMore,
    datasetTotal,
    filteredTotal,
    loadMore,
    loadingMore,
    refetch,
  } = useVenuesFeed(feedRequest);

  // `userLocation` / `nearMe` are passed through currentFilters for ranking
  // but they don't count as user-applied filters — keep rails visible while
  // we know where the user is.
  const hasAnyFilters = Object.keys(currentFilters).some(
    (k) => k !== 'userLocation' && k !== 'nearMe',
  );
  const showRails = VENUES_V2_ENABLED && !hasAnyFilters && viewMode === 'grid';
  const showFeature = showRails && !nearMe && !chipKey && sortBy === 'relevance';
  const fallbackFeature = showFeature
    ? venues.find(
        (venue) => !venueClosureLabel(venue) && !venue.safety_gated && Boolean(venue.description),
      )
    : undefined;
  const { venues: recentVenues } = useRecentVenues(8, !hasAnyFilters && !VENUES_V2_ENABLED);

  const updateParams = useCallback(
    (updates: Record<string, string | undefined>, opts?: { replace?: boolean }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(updates)) {
            if (v === undefined || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: opts?.replace ?? false },
      );
    },
    [setSearchParams],
  );

  const setSortBy = useCallback(
    (next: string) =>
      updateParams({
        sort: next === (VENUES_V2_ENABLED ? 'relevance' : 'featured') ? undefined : next,
      }),
    [updateParams],
  );
  const setViewMode = useCallback(
    (next: 'grid' | 'map') => updateParams({ view: next === 'grid' ? undefined : next }),
    [updateParams],
  );

  /** VenueFilters hands over a full filter set: it goes to the URL (which the
   *  request is derived from), and near me to its own state. */
  const handleFiltersChange = (filters: Record<string, unknown>) => {
    setNearMe(Boolean(filters.nearMe));
    const list = (v: unknown) =>
      Array.isArray(v) && v.length > 0 ? (v as string[]).join(',') : undefined;
    const nextParams = {
      q: typeof filters.search === 'string' ? filters.search : undefined,
      category: typeof filters.category === 'string' ? filters.category : undefined,
      city: typeof filters.city === 'string' && filters.city ? filters.city : undefined,
      tags: list(filters.tags),
      amenities: list(filters.amenities),
      services: list(filters.services),
      accessibility: list(filters.accessibilityAttributes),
      groups: list(filters.targetGroups),
      openNow: filters.openNow ? '1' : undefined,
      price: typeof filters.priceLevel === 'number' ? String(filters.priceLevel) : undefined,
      radius: typeof filters.radiusKm === 'number' ? String(filters.radiusKm) : undefined,
    };
    // Discrete filter toggles (category/city/tags/…) PUSH a history entry so
    // Back reverts the last change; debounced search-as-you-type REPLACES to
    // avoid flooding history with a keystroke per entry. Decide by whether any
    // non-`q` param actually changed vs the current URL.
    const nonSearchChanged = Object.entries(nextParams).some(([k, v]) => {
      if (k === 'q') return false;
      return (searchParams.get(k) ?? undefined) !== (v ?? undefined);
    });
    updateParams(nextParams, { replace: !nonSearchChanged });
  };

  const handleViewDetails = (venue: Venue) => {
    setSelectedVenue(venue);
  };

  useEffect(() => {
    if (loading || venues.length === 0 || viewMode !== 'grid') return;
    const links: HTMLLinkElement[] = [];
    for (const v of venues.slice(0, 4)) {
      const src = getVenueVisual(v).src;
      if (!src) continue;
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.href = src;
      document.head.appendChild(link);
      links.push(link);
    }
    return () => {
      for (const l of links) l.remove();
    };
  }, [loading, venues, viewMode]);

  // pb-6 preserves the inter-row gap between absolutely-positioned virtual rows.
  const gridClass = 'grid gap-6 pb-6 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';
  const gridColumns = useGridColumns(VENUES_GRID_BREAKPOINTS);

  // overflow-x-CLIP, not -hidden: `overflow-x: hidden` computes overflow-y to
  // `auto`, which makes this div a scroll container and silently kills
  // `position: sticky` for every descendant (it broke the sticky result bar
  // below). `clip` contains the same horizontal overflow without creating a
  // scroll container. Matches LayoutShell's own <main>.
  return (
    <div className="min-h-screen overflow-x-clip">
      <AchievementToast />
      <PageContainer className="min-w-0 space-y-4 pt-4 md:space-y-4 md:pt-6">
        <header className="grid items-center gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8">
          <div className="min-w-0">
            <h1 className="break-words font-display text-6xl leading-none tracking-tight md:text-8xl rtl:font-sans rtl:font-bold">
              {t('venues.title', 'Venues')}
            </h1>
          </div>
          {showFeature && <VenuesHero fallback={fallbackFeature} />}
        </header>

        <VenueFilters
          key={`${urlSearch}|${urlCategory}`}
          initialSearch={urlSearch}
          initialCategory={urlCategory}
          initialCity={urlCity}
          initialTags={urlTags}
          initialAmenities={urlAmenities}
          initialServices={urlServices}
          initialAccessibilityAttributes={urlAccessibility}
          initialTargetGroups={urlTargetGroups}
          preferenceChips={
            <PreferenceChips
              chips={prefChips}
              onToggle={togglePrefChip}
              onForget={forgetPrefChip}
            />
          }
          onFiltersChange={handleFiltersChange}
        />

        {VENUES_V2_ENABLED && (
          <QuickFilters
            value={
              {
                openNow: urlOpenNow || undefined,
                radiusKm: urlRadius ?? undefined,
                priceLevel: urlPrice ?? undefined,
              } as QuickFiltersValue
            }
            hasLocation={!!userLocation}
            onChange={(v) =>
              updateParams({
                openNow: v.openNow ? '1' : undefined,
                radius: v.radiusKm != null ? String(v.radiusKm) : undefined,
                price: v.priceLevel != null ? String(v.priceLevel) : undefined,
              })
            }
          />
        )}

        {/* Toolbar */}
        <div
          className={cn(
            'sticky z-20 mb-4 rounded-container px-2 py-2 sticky-glass',
            STICKY_UNDER_HEADER,
            'flex flex-wrap items-center justify-between gap-4',
          )}
        >
          <div className="flex items-center gap-4">
            {!loading &&
              venues.length > 0 &&
              (() => {
                const hasActiveFilters = Object.keys(currentFilters).length > 0;
                const shown = filteredTotal ?? venues.length;
                const parts: string[] = [];
                if (typeof currentFilters.city === 'string' && currentFilters.city)
                  parts.push(currentFilters.city);
                if (typeof currentFilters.category === 'string' && currentFilters.category)
                  parts.push(
                    t(`venueCategories.${currentFilters.category}`, {
                      defaultValue: currentFilters.category.replace(/[_-]/g, ' '),
                    }),
                  );
                return (
                  <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
                    {!hasActiveFilters && datasetTotal !== null && datasetTotal > shown
                      ? t('venues.resultCountOf', 'Venues: {{n}} of {{total}}', {
                          n: shown.toLocaleString(i18n?.language),
                          total: datasetTotal.toLocaleString(i18n?.language),
                        })
                      : t('venues.resultCount', 'Venues: {{n}}', {
                          n: shown.toLocaleString(i18n?.language),
                        })}
                    {parts.length > 0 && (
                      <span className="ml-1 text-xs">· {parts.join(' · ')}</span>
                    )}
                  </p>
                );
              })()}
          </div>

          <div className="flex items-center gap-2">
            <Select value={sortBy} onValueChange={setSortBy}>
              {/* Sort as a symbol; the trigger's own chevron is hidden. */}
              <SelectTrigger
                aria-label={t('pages.venues.sortBy', 'Sort venues')}
                title={t('pages.venues.sortBy', 'Sort venues')}
                className="h-11 w-11 justify-center px-0 [&>svg:last-child]:hidden"
              >
                <TransitIcon name="sort" size={18} aria-hidden />
              </SelectTrigger>
              <SelectContent>
                {VENUES_V2_ENABLED && (
                  <SelectItem value="relevance">
                    {t('pages.venues.sortRelevance', 'For you')}
                  </SelectItem>
                )}
                <SelectItem value="featured">
                  {t('pages.venues.sortFeatured', 'Featured')}
                </SelectItem>
                <SelectItem value="nearest">{t('pages.venues.sortNearest', 'Nearest')}</SelectItem>
                <SelectItem value="created_at">{t('pages.venues.sortNewest', 'Newest')}</SelectItem>
                <SelectItem value="name">{t('pages.venues.sortName', 'Name')}</SelectItem>
                <SelectItem value="category">
                  {t('pages.venues.sortCategory', 'Category')}
                </SelectItem>
                <SelectItem value="city">{t('pages.venues.sortCity', 'City')}</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex overflow-hidden rounded-element">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setViewMode('grid')}
                className={cn('h-9 w-9 rounded-element px-2', viewMode === 'grid' && 'bg-accent')}
                aria-label={t('pages.venues.gridView', 'Grid view')}
              >
                <Grid size={16} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setViewMode('map')}
                className={cn('h-9 w-9 rounded-element px-2', viewMode === 'map' && 'bg-accent')}
                aria-label={t('pages.venues.mapView', 'Map view')}
              >
                <Map size={16} />
              </Button>
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {viewMode === 'grid' ? (
            <motion.div
              key="grid"
              className="flex flex-col gap-12"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={tweens.fast}
            >
              {error && !loading && <ErrorState message={error} onRetry={refetch} />}

              {loading && (
                <LoadingRegion
                  label={t('cities.detail.loadingVenues', 'Loading venues')}
                  onRetry={refetch}
                  className={gridClass}
                >
                  {Array.from({ length: 8 }).map((_, i) => (
                    <SkeletonCard key={i} />
                  ))}
                </LoadingRegion>
              )}

              {!loading &&
                !error &&
                venues.length === 0 &&
                (datasetTotal === 0 ||
                (datasetTotal === null && Object.keys(currentFilters).length === 0) ? (
                  <EmptyState
                    icon={MapPin}
                    variant="empty"
                    title={t('pages.venues.emptyDataset.title', 'No venues yet')}
                    description={t(
                      'pages.venues.emptyDataset.body',
                      "We haven't added any venues here yet. Help us grow the guide by submitting one.",
                    )}
                    primaryAction={{
                      label: t('pages.venues.submitVenue', 'Submit a Venue'),
                      onClick: () => navigate('/submit/venue'),
                    }}
                  />
                ) : (
                  <EmptyState
                    icon={MapPin}
                    variant="filtered"
                    title={t('pages.venues.filteredEmpty.title', 'No venues match your filters')}
                    description={t(
                      'pages.venues.filteredEmpty.body',
                      'Try adjusting your filters or search to see more results.',
                    )}
                    secondaryAction={
                      Object.keys(currentFilters).length > 0
                        ? {
                            label: t('pages.venues.clearFilters', 'Clear Filters'),
                            onClick: () => handleFiltersChange({}),
                            variant: 'outline',
                          }
                        : undefined
                    }
                  />
                ))}

              {/* Section header for canonical grid when V2 + filters active */}
              {VENUES_V2_ENABLED && hasAnyFilters && !loading && venues.length > 0 && (
                <h2 className="text-headline font-semibold tracking-tight -mb-6">
                  {t('venues.results.title', 'Matching venues')}
                </h2>
              )}

              {!loading && venues.length > 0 && (
                <VirtualizedGrid
                  packPhotos
                  items={venues}
                  columns={gridColumns}
                  rowClassName={gridClass}
                  estimateRowHeight={420}
                  virtualizeAfter={12}
                  overscan={2}
                  itemKey={(venue) => venue.id}
                  renderItem={(venue, index) => (
                    <div className={index >= PAGE_SIZE ? 'content-enter' : undefined}>
                      <VenueCard
                        venue={venue}
                        onViewDetails={handleViewDetails}
                        coverAspect="hero"
                      />
                    </div>
                  )}
                />
              )}

              {venues.length > 0 && (
                <LoadMore
                  hasMore={hasMore}
                  loading={loadingMore}
                  // The next page of the request that built this list.
                  onLoadMore={loadMore}
                  resetKey={chipKey}
                />
              )}
              {/* Legacy "Recently added" rail only when V2 flag is OFF */}
              {!VENUES_V2_ENABLED &&
                !loading &&
                !hasAnyFilters &&
                recentVenues.length >= 4 &&
                (() => {
                  const mainIds = new Set(venues.slice(0, 24).map((v) => v.id));
                  const rail = recentVenues.filter((v) => !mainIds.has(v.id)).slice(0, 8);
                  if (rail.length < 4) return null;
                  return (
                    <section aria-label="Recently added venues" className="-mt-1">
                      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                        {t('pages.venues.recentlyAdded', 'Recently added')}
                      </h2>
                      <div className="flex gap-4 overflow-x-auto pb-2 -mx-4 px-4">
                        {rail.map((venue) => (
                          <div key={venue.id} className="w-64 flex-shrink-0">
                            <VenueCard venue={venue} onViewDetails={handleViewDetails} />
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })()}

              {/* Below the 24-card grid: mount (and fetch) only on approach, so
                  first paint doesn't render rails nobody can see yet.
                  VenuesRails already defers each rail itself (its placeholders
                  must stay attached; see e2e/offscreen-discovery.spec.ts). */}
              {showRails && (
                <DeferredSection rootMargin="400px 0px">
                  <GuidesRail
                    title={t('guides.rail.titleWorldwide', 'Guides from everywhere')}
                    filters={{ entityType: 'venue', limit: 6 }}
                  />
                </DeferredSection>
              )}

              {showRails && (
                <VenuesRails
                  userLocation={userLocation}
                  primaryCityId={primaryCity.id}
                  primaryCityName={primaryCity.name}
                />
              )}

              {showRails && (
                <DeferredSection rootMargin="400px 0px">
                  <div className="flex flex-col gap-12">
                    <LeaderboardWidget cityId={primaryCity.id} cityName={primaryCity.name} />
                    {user && <VenuesPersonalStrip />}
                  </div>
                </DeferredSection>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="map"
              className="relative h-[calc(100dvh-12rem)] sm:h-[700px] w-full overflow-hidden rounded-container"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={tweens.fast}
            >
              <Suspense fallback={<div className="h-full w-full bg-muted" aria-hidden="true" />}>
                <MapShell surface="venues" height={700} filtersOverride={mapFilters} />
              </Suspense>
              {!loading && filteredTotal === 0 && Object.keys(currentFilters).length > 0 && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60 pointer-events-none">
                  <div className="pointer-events-auto rounded-element bg-background p-6 text-center">
                    <MapPin className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                    <p className="text-sm font-medium">
                      {t('pages.venues.filteredEmpty.title', 'No venues match your filters')}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => handleFiltersChange({})}
                    >
                      {t('pages.venues.clearFilters', 'Clear Filters')}
                    </Button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </PageContainer>
    </div>
  );
};

export default Venues; // Must mirror gridClass's breakpoint column counts (sm/md/lg).
const VENUES_GRID_BREAKPOINTS = [
  { minWidth: 0, columns: 1 },
  { minWidth: 640, columns: 2 },
  { minWidth: 768, columns: 3 },
  { minWidth: 1024, columns: 4 },
];
