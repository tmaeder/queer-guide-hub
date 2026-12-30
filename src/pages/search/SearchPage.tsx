import { Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Filter, Navigation, Search, Sparkles, X } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useIsMobile } from '@/hooks/use-mobile';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuth } from '@/hooks/useAuth';
import { useAssistant } from '@/hooks/useAssistant';
import { useDidYouMean } from '@/hooks/useDidYouMean';
import { useTrackClick } from '@/hooks/useSearchActions';
import { usePreferenceChips, priceRangeFromChips } from '@/hooks/usePreferenceChips';
import {
  useSearch,
  useSearchOverview,
  type SearchFilters,
  type SearchResult,
} from '@/hooks/useSearch';
import { readSearchFilters, writeSearchFilters } from '@/lib/searchParams';
import { trackSearchUx, getSessionId } from '@/lib/searchClient';
import { hrefForEntity } from '@/lib/searchRoutes';
import {
  getTypeConfig,
  filtersForSearchScope,
  SORT_META,
  VIEW_META,
  workerSort,
  type SearchSortId,
  type SearchViewMode,
} from '@/config/searchTypeConfig';
import type { AssistantCard } from '@/lib/assistantClient';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { FeedbackButton } from '@/components/feedback/FeedbackButton';
import { SearchScopeChips } from '@/components/search/SearchScopeChips';
import { ActiveFilterChips } from '@/components/search/ActiveFilterChips';
import { SavedSearchesMenu } from '@/components/search/SavedSearchesMenu';
import { BackToTopButton } from '@/components/search/BackToTopButton';
import { ResultsMapView } from '@/components/search/ResultsMapView';
import { SearchCalendarView } from '@/components/search/SearchCalendarView';
import { SearchAskPanel } from '@/components/search/SearchAskPanel';
import { PreferenceChips } from '@/components/preferences/PreferenceChips';
import { LoadMore } from '@/components/transit/LoadMore';
import { VirtualizedGrid } from '@/components/ui/VirtualizedGrid';
import { useGridColumns } from '@/components/ui/useGridColumns';
import { scopeLabel } from '@/lib/searchScopeLabel';
import { cn } from '@/lib/utils';
import { FacetRail } from './FacetRail';
import { ResultCard } from '@/components/search/ResultCard';
import { searchPointId } from '@/lib/searchHighlight';
import { ZeroState } from './ZeroState';
import { MemberMatches } from './MemberMatches';
import { DatingToggle } from '@/components/people/DatingToggle';
import { lazyRetry } from '@/utils/lazyRetry';

const UserDirectory = lazyRetry(() => import('@/pages/UserDirectory'));
const IntimateDiscovery = lazyRetry(() => import('@/pages/intimate/IntimateDiscovery'));

const MAX_HEADING_QUERY_LEN = 80;
/** Results follow the input after this pause; the URL and analytics follow later. */
const LIVE_DEBOUNCE_MS = 150;
const COMMIT_DEBOUNCE_MS = 800;
const NEAR_ME_RADIUS_KM = 10;
const GRID_BREAKPOINTS = [
  { minWidth: 0, columns: 1 },
  { minWidth: 768, columns: 2 },
  { minWidth: 1280, columns: 3 },
];

function countActiveFilters(f: SearchFilters): number {
  return (
    (f.types?.length || 0) +
    (f.location ? 1 : 0) +
    (f.categories?.length || 0) +
    (f.tags?.length || 0) +
    (f.cluster_ids?.length || 0) +
    (f.target_groups?.length || 0) +
    (f.priceRange ? 1 : 0) +
    (f.dateRange ? 1 : 0) +
    (f.free ? 1 : 0) +
    (f.featured ? 1 : 0) +
    (f.lat != null && f.lng != null ? 1 : 0)
  );
}

/**
 * /search. Results follow the input as the reader types (Typesense answers in
 * tens of milliseconds), the filter rail sits beside them, and every control
 * writes the URL so a search can be shared, saved and reloaded.
 *
 * Three query values, on purpose:
 * - `draft`: what is in the input; drives the results.
 * - the URL `q`: written after a pause or on Enter, with replace so typing does
 *   not fill the history.
 * - analytics: only a request for the committed query counts as a search, so
 *   "sa", "sau", "saun" are not logged as three searches.
 */
export default function SearchPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useLocalizedNavigate();
  const trackClick = useTrackClick();
  const isMobile = useIsMobile();
  const inputRef = useRef<HTMLInputElement>(null);

  const urlQuery = searchParams.get('q') || '';
  const [draft, setDraft] = useState(urlQuery);
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  if (urlQuery !== prevUrlQuery) {
    setPrevUrlQuery(urlQuery);
    if (urlQuery.trim() !== draft.trim()) setDraft(urlQuery);
  }
  const query = draft;
  const committed = draft.trim() === urlQuery.trim();

  const filters = useMemo(() => readSearchFilters(searchParams), [searchParams]);
  const geoActive = filters.lat != null && filters.lng != null;
  const activeScope = filters.types?.length === 1 ? filters.types[0] : null;
  const config = getTypeConfig(activeScope);
  const availableSorts = config.sorts.filter((s) => s !== 'distance' || geoActive);
  const requestedView = searchParams.get('view') as SearchViewMode | null;
  const view =
    requestedView && config.views.includes(requestedView) ? requestedView : config.defaultView;
  const requestedSort = searchParams.get('sort') as SearchSortId | null;
  const sortId: SearchSortId =
    requestedSort && availableSorts.includes(requestedSort)
      ? requestedSort
      : geoActive && config.sorts.includes('distance')
        ? 'distance'
        : 'relevance';

  const {
    chips: prefChips,
    toggle: togglePrefChip,
    forget: forgetPrefChip,
  } = usePreferenceChips(['budget']);
  const supportsPrice = config.filters.includes('price');
  const chipPriceRange = supportsPrice ? priceRangeFromChips(prefChips) : undefined;
  const effectiveFilters = useMemo<SearchFilters>(
    () =>
      chipPriceRange && !filters.priceRange ? { ...filters, priceRange: chipPriceRange } : filters,
    [filters, chipPriceRange],
  );

  const { user } = useAuth();
  // Members is not a content type: it is the /meet/members directory, with its
  // own filters, shown here for signed-in users (?scope=members).
  const membersScope = !!user && searchParams.get('scope') === 'members';
  // Dating is a filter on Members, as on /meet: it switches to the opted-in,
  // 18+ dating list with its own filters (roles, kinks, hanky, …).
  const datingOn = membersScope && searchParams.get('dating') === '1';
  const toggleDating = () => {
    const p = new URLSearchParams(searchParams);
    if (datingOn) p.delete('dating');
    else p.set('dating', '1');
    setSearchParams(p);
  };
  const identity = { userId: user?.id ?? null, sessionId: getSessionId() };
  const fetchOptions = { debounceMs: LIVE_DEBOUNCE_MS, keepPrevious: true, count: committed };

  // "All" with a query: a section per type. A scope or a filter-only browse is
  // one ranked list.
  const overviewMode = query.trim().length > 0 && activeScope === null;
  const overview = useSearchOverview(query, effectiveFilters, identity, {
    ...fetchOptions,
    enabled: overviewMode,
  });
  const overviewBroken =
    !overview.loading && overview.groups.length === 0 && overview.failedTypes.length > 0;
  const showOverview = overviewMode && overview.supported && !overview.errorKind && !overviewBroken;

  const [page, setPage] = useState(0);
  const flat = useSearch(query, effectiveFilters, page, workerSort(sortId), identity, {
    ...fetchOptions,
    enabled: !showOverview,
  });
  const loading = showOverview ? overview.loading : flat.loading;
  const errorKind = showOverview ? overview.errorKind : flat.errorKind;
  const error = showOverview ? overview.error : flat.error;
  const totalHits = showOverview ? overview.totalHits : flat.totalHits;
  const cityFilter = showOverview ? overview.cityFilter : flat.cityFilter;
  const facets = showOverview ? overview.facets : flat.facets;
  const refetch = showOverview ? overview.refetch : flat.refetch;

  // ── Pages accumulate under one key; a new search starts a new list ──────
  const resultsKey = flat.resultsKey;
  const [prevResultsKey, setPrevResultsKey] = useState(resultsKey);
  if (resultsKey !== prevResultsKey) {
    setPrevResultsKey(resultsKey);
    setPage(0);
  }
  const [resultPages, setResultPages] = useState<{
    key: string;
    pages: Record<number, SearchResult[]>;
  }>({
    key: '',
    pages: {},
  });
  if (
    !flat.loading &&
    !flat.errorKind &&
    (resultPages.key !== resultsKey || resultPages.pages[page] !== flat.results)
  ) {
    setResultPages({
      key: resultsKey,
      pages: { ...(resultPages.key === resultsKey ? resultPages.pages : {}), [page]: flat.results },
    });
  }
  const accumulated = useMemo(() => {
    if (resultPages.key !== resultsKey) return [];
    const seen = new Map<string, SearchResult>();
    for (const r of Object.values(resultPages.pages).flat()) {
      const k = `${r.type}-${r.objectID}`;
      if (!seen.has(k)) seen.set(k, r);
    }
    return Array.from(seen.values());
  }, [resultsKey, resultPages]);
  // Keep the last list on screen while the next search loads: typing must not
  // flash an empty page between keystrokes.
  const [stable, setStable] = useState<SearchResult[]>([]);
  if (!flat.loading && stable !== accumulated) setStable(accumulated);
  const results = flat.loading && accumulated.length === 0 ? stable : accumulated;
  const hasMore = !flat.errorKind && accumulated.length < flat.totalHits;

  // Exact per-type counts: the overview's totals, or the Typesense type facet
  // on an unscoped list (Typesense counts the same set it returns; the
  // Postgres facet does not, so it gets no counts).
  const typesenseServed = results[0]?._source === 'typesense';
  const scopeCounts = useMemo(() => {
    if (showOverview && !overview.loading && !overview.error) {
      return {
        ...Object.fromEntries(overview.groups.map((g) => [g.type, g.total])),
        ...Object.fromEntries(
          [...overview.failedTypes, ...overview.pendingTypes].map((type) => [type, null]),
        ),
      };
    }
    if (!activeScope && typesenseServed && facets.type) return facets.type;
    return undefined;
  }, [showOverview, overview, activeScope, typesenseServed, facets.type]);

  // ── URL writes ─────────────────────────────────────────────────────────
  const commit = (
    next: SearchFilters,
    nextSort: SearchSortId = sortId,
    nextView: SearchViewMode | null = requestedView,
  ) => {
    const params = writeSearchFilters(draft, next, nextSort);
    if (nextView) params.set('view', nextView);
    setSearchParams(params);
  };

  // Commit the typed query after a pause. Replace, so Back leaves the page
  // instead of stepping through every word.
  const settled = useDebounce(draft, COMMIT_DEBOUNCE_MS);
  useEffect(() => {
    if (settled.trim() === urlQuery.trim()) return;
    const params = new URLSearchParams(searchParams);
    if (settled.trim()) params.set('q', settled.trim());
    else params.delete('q');
    params.delete('everywhere');
    setSearchParams(params, { replace: true });
  }, [settled, urlQuery, searchParams, setSearchParams]);

  const submit = () => {
    const params = new URLSearchParams(searchParams);
    if (draft.trim()) params.set('q', draft.trim());
    else params.delete('q');
    params.delete('everywhere');
    setSearchParams(params, { replace: committed });
    inputRef.current?.blur();
  };

  const changeFilters = (next: SearchFilters) => {
    const nextScope = next.types?.length === 1 ? next.types[0] : null;
    commit(nextScope === activeScope ? next : filtersForSearchScope(next, nextScope));
  };
  const changeScope = (scope: string | null) => {
    const next = filtersForSearchScope(filters, scope);
    const cfg = getTypeConfig(scope);
    const nextSort: SearchSortId =
      next.lat != null && next.lng != null && cfg.sorts.includes('distance')
        ? 'distance'
        : (cfg.sorts[0] ?? 'relevance');
    commit(next, nextSort, null);
  };
  const changeSort = (s: string) => {
    commit(filters, s as SearchSortId);
    void trackSearchUx('facet_apply', { facet: 'sort', value: s, query });
  };
  const clearAll = () => commit({ types: filters.types }, 'relevance');
  const refineByTag = (tag: string) => {
    const current = filters.tags ?? [];
    if (!current.includes(tag)) changeFilters({ ...filters, tags: [...current, tag] });
  };

  // ── Near me ────────────────────────────────────────────────────────────
  const [geo, setGeo] = useState<'idle' | 'locating' | 'denied'>('idle');
  const nearMe = () => {
    if (!('geolocation' in navigator)) return setGeo('denied');
    setGeo('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo('idle');
        const cfg = getTypeConfig(activeScope);
        commit(
          {
            ...filters,
            location: undefined,
            lat: +pos.coords.latitude.toFixed(4),
            lng: +pos.coords.longitude.toFixed(4),
            radius: NEAR_ME_RADIUS_KM,
          },
          cfg.sorts.includes('distance') ? 'distance' : sortId,
        );
      },
      () => setGeo('denied'),
      { timeout: 8000, maximumAge: 300_000 },
    );
  };

  // ── Map ↔ list selection ──────────────────────────────────────────────
  const [selectedPoint, setSelectedPoint] = useState<string | null>(null);
  const selectPoint = (id: string | null) => {
    setSelectedPoint(id);
    if (id)
      document
        .querySelector(`[data-point-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  // ── Analytics ──────────────────────────────────────────────────────────
  const trackResultClick = useCallback(
    (r: SearchResult) => trackClick({ type: r.type, id: r.objectID }, 'search', { query }),
    [trackClick, query],
  );
  const trackZero = useEffectEvent((q: string) => {
    void trackSearchUx('zero_results', { query: q, scope: activeScope || 'all' });
  });
  const tooShort = flat.tooShort;
  useEffect(() => {
    if (!committed || urlQuery.trim().length < 2 || loading || tooShort) return;
    if (totalHits === 0 && !errorKind) trackZero(urlQuery);
  }, [committed, urlQuery, totalHits, loading, tooShort, errorKind]);
  const dymHit = useDidYouMean(
    urlQuery,
    committed &&
      urlQuery.trim().length >= 2 &&
      !loading &&
      !tooShort &&
      totalHits === 0 &&
      !errorKind,
  );

  // "/" focuses the search box, as on most search pages.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        e.key !== '/' ||
        e.metaKey ||
        e.ctrlKey ||
        target?.closest('input,textarea,select,[contenteditable="true"]')
      )
        return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Ask the guide ──────────────────────────────────────────────────────
  const [askOpen, setAskOpen] = useState(false);
  const assistant = useAssistant();
  const openAsk = () => {
    setAskOpen(true);
    if (query.trim() && assistant.messages.length === 0 && !assistant.pending)
      void assistant.send(query.trim());
  };
  const openCard = (card: AssistantCard) => {
    setAskOpen(false);
    navigate(
      hrefForEntity({
        type: card.type,
        slug: card.slug as string,
        id: card.objectID,
        title: card.title,
      }),
    );
  };

  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = countActiveFilters(filters);
  const hasQuery = query.trim().length > 0;
  const browsing = hasQuery || activeFilterCount > 0;
  const showSkeleton = showOverview
    ? overview.loading && overview.groups.length === 0
    : flat.loading && results.length === 0;
  const isEmpty = showOverview ? overview.groups.length === 0 : results.length === 0;
  const gridColumns = useGridColumns(GRID_BREAKPOINTS);
  const shortQuery =
    query.length > MAX_HEADING_QUERY_LEN ? `${query.slice(0, MAX_HEADING_QUERY_LEN)}…` : query;
  const countLine =
    loading && results.length === 0
      ? t('search.searching', 'Searching…')
      : hasQuery
        ? t('search.resultsCount', {
            defaultValue: '{{count, number}} results for "{{q}}"',
            count: totalHits,
            q: shortQuery,
          })
        : browsing
          ? t('search.resultsCountPlain', {
              defaultValue: '{{count, number}} results',
              count: totalHits,
            })
          : '';
  // Announced once the list settles, not per keystroke.
  const announced = useDebounce(loading ? '' : countLine, 600);

  const rail = (
    <FacetRail
      query={query.trim()}
      filters={filters}
      facets={facets}
      stats={showOverview ? null : flat.facetStats}
      filterKeys={config.filters}
      onChange={changeFilters}
      onClearAll={clearAll}
    />
  );

  const mapView = view === 'map' && !showOverview;
  const scrollToMobileMap = useCallback(
    (panel: HTMLDivElement | null) => {
      if (!panel || !isMobile) return;
      const frame = requestAnimationFrame(() => panel.scrollIntoView?.({ block: 'center' }));
      return () => cancelAnimationFrame(frame);
    },
    [isMobile],
  );

  return (
    <div className="relative">
      <PageContainer className="relative pt-4 md:pt-6">
        {/* ── Query ─────────────────────────────────────────────────── */}
        <header className="flex flex-col gap-2 pb-2">
          <h1 className="sr-only">{t('search.resultsTitle', 'Search')}</h1>
          <form
            role="search"
            aria-label={t('search.resultsTitle', 'Search')}
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="relative"
          >
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              ref={inputRef}
              type="search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('search.placeholder', 'Search venues, events, people, places…')}
              aria-label={t('search.resultsTitle', 'Search')}
              aria-describedby="search-count"
              autoComplete="off"
              enterKeyHint="search"
              className="h-14 w-full rounded-container border border-input bg-card pl-12 pr-24 text-body-lg font-bold shadow-soft placeholder:font-normal placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
            />
            <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-2">
              {loading && hasQuery && <TrackLoader size={18} />}
              {draft ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraft('');
                    inputRef.current?.focus();
                  }}
                  className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={t('search.clearQuery', 'Clear search')}
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <kbd className="hidden rounded-badge bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground sm:inline">
                  /
                </kbd>
              )}
            </div>
          </form>

          {hasQuery && (cityFilter || filters.everywhere) && (
            <div className="text-13">
              <p className="text-muted-foreground">
                {cityFilter
                  ? t('search.cityOnly', {
                      defaultValue: 'Only results in {{city}}.',
                      city: cityFilter,
                    })
                  : t('search.cityEverywhere', 'Showing results from everywhere.')}{' '}
                <button
                  type="button"
                  className="rounded-badge font-bold text-foreground underline underline-offset-2"
                  onClick={() => {
                    const params = new URLSearchParams(searchParams);
                    if (cityFilter) params.set('everywhere', '1');
                    else params.delete('everywhere');
                    setSearchParams(params);
                  }}
                >
                  {cityFilter
                    ? t('search.searchEverywhere', 'Search everywhere')
                    : t('search.searchInCity', 'Only this city')}
                </button>
              </p>
            </div>
          )}
          <p className="sr-only" aria-live="polite">
            {announced}
          </p>
        </header>

        {(browsing || membersScope) && (
          <SearchScopeChips
            activeScope={membersScope ? null : activeScope}
            onScopeChange={changeScope}
            counts={scopeCounts}
            hideEmpty={!!scopeCounts}
            extra={
              user
                ? {
                    label: t('search.members', 'Members'),
                    active: membersScope,
                    onClick: () => {
                      const p = new URLSearchParams();
                      if (urlQuery) p.set('q', urlQuery);
                      p.set('scope', 'members');
                      setSearchParams(p);
                    },
                  }
                : undefined
            }
            // Bleed to the page gutter so the first chip lines up with the
            // search box while the scroll fade still reaches the edge.
            className="-mx-4 scroll-px-4 px-4 py-1 sm:-mx-6 sm:scroll-px-6 sm:px-6"
          />
        )}

        {membersScope ? (
          <div className="pt-2">
            <Suspense fallback={<PageLoadingState count={6} />}>
              {datingOn ? (
                <IntimateDiscovery
                  embedded
                  query={urlQuery}
                  leading={<DatingToggle on onToggle={toggleDating} />}
                />
              ) : (
                <UserDirectory
                  embedded
                  query={urlQuery}
                  leading={<DatingToggle on={false} onToggle={toggleDating} />}
                />
              )}
            </Suspense>
          </div>
        ) : (
          <div
            className={cn(
              'grid gap-8 pt-2',
              browsing &&
                // The rail column exists only while the rail has a filter group;
                // an empty rail would otherwise hold 16rem of blank space.
                'lg:has-[[data-facet-group]]:grid-cols-[16rem_minmax(0,1fr)]',
            )}
          >
            {browsing && (
              <aside
                className="hidden lg:has-[[data-facet-group]]:block"
                aria-label={t('search.filters', 'Filters')}
              >
                <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-8 pr-2">
                  {rail}
                </div>
              </aside>
            )}

            <main className="min-w-0">
              {browsing && (
                <>
                  {/* ── Toolbar ─────────────────────────────────────── */}
                  <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <p
                      id="search-count"
                      className="basis-full text-15 font-bold tabular-nums sm:mr-auto sm:basis-auto"
                    >
                      {countLine}
                    </p>
                    <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] sm:flex-none [&::-webkit-scrollbar]:hidden">
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0 gap-2 lg:hidden"
                        onClick={() => setFiltersOpen(true)}
                      >
                        <Filter className="h-4 w-4" />
                        {t('search.filters', 'Filters')}
                        {activeFilterCount > 0 && (
                          <span className="tabular-nums">· {activeFilterCount}</span>
                        )}
                      </Button>
                      {!showOverview && (
                        <Select value={sortId} onValueChange={changeSort}>
                          <SelectTrigger
                            className="h-9 w-auto shrink-0 gap-2"
                            aria-label={t('search.sortBy', 'Sort')}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="z-50">
                            {availableSorts.map((s) => {
                              const meta = SORT_META[s];
                              const publication =
                                activeScope === 'news' || activeScope === 'milestone';
                              const label =
                                publication && s === 'date_asc'
                                  ? t('search.sort.oldestFirst', 'Oldest first')
                                  : publication && s === 'date_desc'
                                    ? t('search.sort.newestFirst', 'Newest first')
                                    : t(meta.labelKey, meta.label);
                              return (
                                <SelectItem key={s} value={s}>
                                  {label}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      )}
                      {config.filters.includes('geo') && !geoActive && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="shrink-0 gap-2"
                          onClick={nearMe}
                          disabled={geo === 'locating'}
                          aria-label={t('search.nearMe', 'Near me')}
                          title={t('search.nearMe', 'Near me')}
                        >
                          {geo === 'locating' ? (
                            <TrackLoader size={16} />
                          ) : (
                            <Navigation className="h-4 w-4" />
                          )}
                          <span className="hidden xl:inline">{t('search.nearMe', 'Near me')}</span>
                        </Button>
                      )}
                      {geo === 'denied' && (
                        <span role="status" className="shrink-0 text-xs text-muted-foreground">
                          {t(
                            'search.locationDenied',
                            'Location is off. Pick a city in the filters instead.',
                          )}
                        </span>
                      )}

                      <div className="ml-auto flex shrink-0 items-center gap-2 sm:ml-0">
                        {!showOverview && config.views.length > 1 && (
                          <div
                            role="group"
                            aria-label={t('search.view', 'Result view')}
                            className="flex rounded-element bg-muted p-0.5"
                          >
                            {config.views.map((v) => {
                              const meta = VIEW_META[v];
                              const Icon = meta.Icon;
                              const on = view === v;
                              return (
                                <button
                                  key={v}
                                  type="button"
                                  aria-pressed={on}
                                  aria-label={t(meta.labelKey, meta.label)}
                                  onClick={() =>
                                    commit(filters, sortId, v === config.defaultView ? null : v)
                                  }
                                  className={cn(
                                    'grid min-h-8 min-w-8 place-items-center rounded-badge',
                                    on
                                      ? 'bg-foreground text-background'
                                      : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  <Icon className="h-4 w-4" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <SavedSearchesMenu
                          currentQueryString={searchParams.toString()}
                          suggestedName={urlQuery}
                          onLoad={(qs) => setSearchParams(new URLSearchParams(qs))}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={openAsk}
                          className="gap-2"
                          aria-label={t('search.ask.title', 'Ask the guide')}
                        >
                          <Sparkles className="h-4 w-4" />
                          <span className="hidden sm:inline">
                            {t('search.ask.title', 'Ask the guide')}
                          </span>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {(activeFilterCount > 0 || (supportsPrice && prefChips.length > 0)) && (
                    <div className="mb-4 flex min-w-0 flex-col gap-2">
                      {supportsPrice && (
                        <PreferenceChips
                          chips={prefChips}
                          onToggle={togglePrefChip}
                          onForget={forgetPrefChip}
                        />
                      )}
                      <ActiveFilterChips filters={filters} onFiltersChange={changeFilters} />
                    </div>
                  )}
                </>
              )}

              {hasQuery && activeScope === null && <MemberMatches query={urlQuery} />}

              {/* ── Results ─────────────────────────────────────────── */}
              {showSkeleton ? (
                <PageLoadingState count={6} variant={view === 'grid' ? 'card' : 'list'} />
              ) : tooShort ? (
                <div className="py-12 text-center">
                  <h2 className="mb-2 text-title font-bold">
                    {t('search.keepTyping', 'Keep typing')}
                  </h2>
                  <p className="text-muted-foreground">
                    {t('search.minChars', 'Enter at least 2 characters to start searching.')}
                  </p>
                </div>
              ) : isEmpty ? (
                <ZeroState
                  query={urlQuery}
                  errorKind={errorKind}
                  error={error}
                  hasFilters={activeFilterCount > 0}
                  onRetry={() => void refetch()}
                  dymTitle={(dymHit?.title || dymHit?.name) as string | undefined}
                  onSuggest={(s) => {
                    setDraft(s);
                    const params = new URLSearchParams();
                    params.set('q', s);
                    setSearchParams(params);
                  }}
                  onAsk={openAsk}
                  // The rail is on screen from lg up; below that, open it as a sheet.
                  onAdjustFilters={() =>
                    window.matchMedia('(min-width: 1024px)').matches
                      ? document.querySelector<HTMLElement>('aside input, aside button')?.focus()
                      : setFiltersOpen(true)
                  }
                  onBrowse={(p) => navigate(p)}
                />
              ) : showOverview ? (
                <div
                  className={cn('flex flex-col gap-10', loading && 'opacity-60')}
                  aria-busy={loading}
                >
                  {overview.groups.map((group) => (
                    <section
                      key={group.type}
                      aria-labelledby={`sec-${group.type}`}
                      data-testid={`search-section-${group.type}`}
                    >
                      <div className="mb-4 flex items-baseline justify-between gap-4">
                        <h2 id={`sec-${group.type}`} className="text-headline">
                          {scopeLabel(t, group.type)}
                          <span className="ml-2 text-15 font-normal tabular-nums text-muted-foreground">
                            {group.total.toLocaleString()}
                          </span>
                        </h2>
                        {group.total > group.hits.length && (
                          <button
                            type="button"
                            className="shrink-0 rounded-badge text-sm font-bold underline underline-offset-2"
                            onClick={() => changeScope(group.type)}
                          >
                            {t('search.seeAll', {
                              defaultValue: 'See all {{count, number}}',
                              count: group.total,
                            })}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-col gap-4">
                        {group.hits.map((r, i) => (
                          <ResultCard
                            key={`${r.type}-${r.objectID}`}
                            result={r}
                            view="list"
                            query={query}
                            onActivate={() =>
                              trackClick({ type: r.type, id: r.objectID }, 'search', {
                                query,
                                view: 'overview',
                                section: group.type,
                                position: i,
                              })
                            }
                            onTagClick={refineByTag}
                            activeTags={filters.tags}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                  {overview.failedTypes.length > 0 && (
                    <p
                      role="status"
                      className="text-sm text-muted-foreground"
                      data-testid="search-overview-partial"
                    >
                      {t('search.someSectionsFailed', {
                        defaultValue: 'These did not load: {{types}}.',
                        types: overview.failedTypes.map((type) => scopeLabel(t, type)).join(', '),
                      })}{' '}
                      <button
                        type="button"
                        className="font-bold underline"
                        onClick={() => void overview.refetch()}
                      >
                        {t('search.retry', 'Retry')}
                      </button>
                    </p>
                  )}
                </div>
              ) : view === 'calendar' ? (
                <div className={cn(loading && 'opacity-60')} aria-busy={loading}>
                  <SearchCalendarView
                    results={results}
                    query={query}
                    onActivate={trackResultClick}
                  />
                </div>
              ) : (
                <div
                  className={cn(mapView && 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}
                >
                  {/* In map view the list steps aside below xl and sits beside the map above it. */}
                  <div
                    className={cn(
                      'transition-opacity',
                      loading && 'opacity-60',
                      mapView && 'hidden xl:block',
                    )}
                    aria-busy={loading}
                  >
                    <VirtualizedGrid
                      items={results}
                      packPhotos={view === 'grid'}
                      columns={view === 'grid' ? gridColumns : 1}
                      rowClassName={
                        view === 'grid'
                          ? 'grid grid-cols-1 gap-4 pb-4 md:grid-cols-2 xl:grid-cols-3'
                          : 'flex flex-col gap-4 pb-4'
                      }
                      estimateRowHeight={view === 'grid' ? 400 : 150}
                      itemKey={(r) => `${r.type}-${r.objectID}`}
                      renderItem={(r) => (
                        <ResultCard
                          result={r}
                          view={view === 'grid' ? 'grid' : 'list'}
                          query={query}
                          onActivate={trackResultClick}
                          onTagClick={refineByTag}
                          activeTags={filters.tags}
                          selected={selectedPoint === searchPointId(r)}
                        />
                      )}
                    />
                    {errorKind && results.length > 0 && (
                      <div role="alert" className="flex flex-wrap items-center gap-4 py-4">
                        <p>{error ?? t('search.error', 'Something went wrong')}</p>
                        <Button variant="outline" onClick={() => void refetch()}>
                          {t('search.retry', 'Retry')}
                        </Button>
                      </div>
                    )}
                    <LoadMore
                      hasMore={hasMore}
                      loading={flat.loading}
                      onLoadMore={() => setPage((p) => p + 1)}
                      resetKey={resultsKey}
                    />
                  </div>
                  {mapView && (
                    <div>
                      <div
                        ref={scrollToMobileMap}
                        data-search-map
                        className="h-[70dvh] overflow-hidden rounded-container shadow-soft md:sticky md:top-24 xl:h-[calc(100dvh-8rem)]"
                      >
                        <ResultsMapView
                          key={resultsKey}
                          results={results}
                          height="100%"
                          selectedId={selectedPoint}
                          onSelectedIdChange={selectPoint}
                          onSearchArea={(a) =>
                            commit({
                              ...filters,
                              location: undefined,
                              lat: +a.lat.toFixed(4),
                              lng: +a.lng.toFixed(4),
                              radius: a.radiusKm,
                            })
                          }
                        />
                      </div>
                      <div data-inline-contribution className="mt-2 flex justify-end md:hidden">
                        <FeedbackButton inline />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </main>
          </div>
        )}
      </PageContainer>

      <BackToTopButton />

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto">
          <SheetHeader className="sr-only">
            <SheetTitle>{t('search.filters', 'Filters')}</SheetTitle>
          </SheetHeader>
          <div className="pb-6 pt-2">{rail}</div>
          <Button className="w-full" onClick={() => setFiltersOpen(false)}>
            {t('search.showResults', {
              defaultValue: 'Show {{count, number}} results',
              count: totalHits,
            })}
          </Button>
        </SheetContent>
      </Sheet>

      <Sheet open={askOpen} onOpenChange={setAskOpen}>
        <SheetContent side={isMobile ? 'bottom' : 'right'} className="w-full p-0 sm:max-w-md">
          <SheetHeader className="sr-only">
            <SheetTitle>{t('search.ask.title', 'Ask the guide')}</SheetTitle>
          </SheetHeader>
          {assistant.turnstile}
          <SearchAskPanel
            messages={assistant.messages}
            pending={assistant.pending}
            error={assistant.error}
            onSend={(m) => void assistant.send(m)}
            onBack={() => setAskOpen(false)}
            onSelectCard={openCard}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}
