import { useEffect, useEffectEvent, useState, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Search, Filter, MapPin, Sparkles } from '@/components/icons';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { readSearchFilters, writeSearchFilters } from '@/lib/searchParams';
import {
  useSearch,
  useSearchOverview,
  type SearchResult,
  type SearchFilters,
} from '@/hooks/useSearch';
import { useAssistant } from '@/hooks/useAssistant';
import { SearchFiltersPanel } from '@/components/search/SearchFiltersPanel';
import { ActiveFilterChips } from '@/components/search/ActiveFilterChips';
import { PreferenceChips } from '@/components/preferences/PreferenceChips';
import { usePreferenceChips, priceRangeFromChips } from '@/hooks/usePreferenceChips';
import { SavedSearchesMenu } from '@/components/search/SavedSearchesMenu';
import { BackToTopButton } from '@/components/search/BackToTopButton';
import { LoadMore } from '@/components/transit/LoadMore';
import { VirtualizedGrid } from '@/components/ui/VirtualizedGrid';
import { useGridColumns } from '@/components/ui/useGridColumns';
import { ResultsMapView } from '@/components/search/ResultsMapView';
import { SearchScopeChips } from '@/components/search/SearchScopeChips';
import { SearchResultCard } from '@/components/search/SearchResultCard';
import { SearchOverview } from '@/components/search/SearchOverview';
import { SearchCalendarView } from '@/components/search/SearchCalendarView';
import { SearchAskPanel } from '@/components/search/SearchAskPanel';
import { useTrackClick } from '@/hooks/useSearchActions';
import { trackSearchUx, getSessionId } from '@/lib/searchClient';
import { useAuth } from '@/hooks/useAuth';
import { useDidYouMean } from '@/hooks/useDidYouMean';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { hrefForEntity } from '@/lib/searchRoutes';
import {
  getTypeConfig,
  filtersForSearchScope,
  VIEW_META,
  SORT_META,
  workerSort,
  type SearchViewMode,
  type SearchSortId,
} from '@/config/searchTypeConfig';
import type { AssistantCard } from '@/lib/assistantClient';
import { cn } from '@/lib/utils';
import { PageContainer } from '@/components/layout/PageContainer';

const MAX_HEADING_QUERY_LEN = 80;
// Must mirror gridClass's breakpoint column counts (md/lg/xl).
const GRID_BREAKPOINTS = [
  { minWidth: 0, columns: 1 },
  { minWidth: 768, columns: 2 },
  { minWidth: 1024, columns: 3 },
  { minWidth: 1280, columns: 4 },
];
const SUGGESTED_SEARCHES = [
  'Berlin venues',
  'Pride events',
  'Drag shows',
  'LGBTQ+ history',
  'Queer artists',
  'Safe spaces',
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
    (f.rating ? 1 : 0) +
    (f.verified ? 1 : 0) +
    (f.lat != null && f.lng != null ? 1 : 0)
  );
}

export default function SearchResults() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useLocalizedNavigate();
  const trackClick = useTrackClick();
  const isMobile = useIsMobile();

  const query = searchParams.get('q') || '';
  const [searchQuery, setSearchQuery] = useState(query);
  const [showFilters, setShowFilters] = useState(false);
  // 0-indexed to match the worker (offset = page × hitsPerPage). Starting at 1
  // would skip the first page of results — fatal for scopes with < hitsPerPage.
  const [page, setPage] = useState(0);
  const [askOpen, setAskOpen] = useState(false);
  const urlKey = searchParams.toString();
  const [prevUrlKey, setPrevUrlKey] = useState(urlKey);
  if (urlKey !== prevUrlKey) {
    setPrevUrlKey(urlKey);
    setPage(0);
  }
  const [prevQuery, setPrevQuery] = useState(query);
  if (query !== prevQuery) {
    setPrevQuery(query);
    setSearchQuery(query);
  }

  const filters = useMemo(() => readSearchFilters(searchParams), [searchParams]);
  const geoActive = filters.lat != null && filters.lng != null;
  const activeScope = filters.types && filters.types.length === 1 ? filters.types[0] : null;
  const config = getTypeConfig(activeScope);
  const availableViews = config.views;
  const availableSorts = config.sorts.filter((s) => s !== 'distance' || geoActive);

  const [viewMode, setViewMode] = useState<SearchViewMode>(config.defaultView);
  const requestedSort = searchParams.get('sort') as SearchSortId | null;
  const defaultSort = geoActive && config.sorts.includes('distance') ? 'distance' : 'relevance';
  const sortId = requestedSort ?? defaultSort;

  // Clamp to what the scope allows (defends against a stale URL/state).
  const effectiveView = availableViews.includes(viewMode) ? viewMode : config.defaultView;
  const effectiveSort = availableSorts.includes(sortId)
    ? sortId
    : (availableSorts[0] ?? 'relevance');

  // Traveling preference chips — the saved budget applies as a default price
  // range unless the user sets one manually. Stays out of filters/URL.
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
    // chipPriceRange is a BUDGET_PRICE_RANGE constant, so its identity is stable.
    [filters, chipPriceRange],
  );

  // Pass identity so the worker personalizes ranking from the profile
  // (interests/home_city → _boostReason). Anonymous users fall back to session.
  const { user } = useAuth();
  const identity = { userId: user?.id ?? null, sessionId: getSessionId() };

  // "All" with a query is the grouped overview: a section per type, each
  // linking to its scoped list. A scope, or a filter-only browse, keeps the
  // flat ranked list. If the worker answers without groups (an older deploy),
  // the page falls back to the flat list.
  const overviewMode = query.trim().length > 0 && activeScope === null;
  const overview = useSearchOverview(query, effectiveFilters, identity, { enabled: overviewMode });
  // A failed overview falls back to the flat list rather than an error screen:
  // the flat search is one call and may well succeed where the fan-out did not.
  // So does an overview where every section's call failed: an empty overview
  // would read as "nothing matched", which nobody established.
  const overviewBroken =
    !overview.loading && overview.groups.length === 0 && overview.failedTypes.length > 0;
  const showOverview = overviewMode && overview.supported && !overview.errorKind && !overviewBroken;

  const flat = useSearch(query, effectiveFilters, page, workerSort(effectiveSort), identity, {
    enabled: !showOverview,
  });
  const { results, tooShort, resultsKey } = flat;
  const loading = showOverview ? overview.loading : flat.loading;
  const error = showOverview ? overview.error : flat.error;
  const errorKind = showOverview ? overview.errorKind : flat.errorKind;
  const totalHits = showOverview ? overview.totalHits : flat.totalHits;
  // A city named in the query ("gay sauna belfast") that the worker applied
  // as a filter. Shown so the count is honest about its scope, with a way out.
  const cityFilter = showOverview ? overview.cityFilter : flat.cityFilter;
  const facets = showOverview ? overview.facets : flat.facets;
  const refetch = showOverview ? overview.refetch : flat.refetch;
  // Exact per-type totals for the scope chips. Only the overview has them;
  // the type facet counts a wider candidate set than a scoped list returns.
  const scopeCounts = useMemo(
    () =>
      showOverview && !overview.loading && !overview.error
        ? {
            ...Object.fromEntries(overview.groups.map((g) => [g.type, g.total])),
            // A failed or still-retrying type's count is unknown, not 0
            // (see SearchScopeChips).
            ...Object.fromEntries(
              [...overview.failedTypes, ...overview.pendingTypes].map((t) => [t, null]),
            ),
          }
        : undefined,
    [
      showOverview,
      overview.loading,
      overview.error,
      overview.groups,
      overview.failedTypes,
      overview.pendingTypes,
    ],
  );

  // ── URL sync ───────────────────────────────────────────────────────────
  const writeParams = useCallback(
    (next: SearchFilters, nextSort: SearchSortId) => {
      setSearchParams(writeSearchFilters(query, next, nextSort));
    },
    [query, setSearchParams],
  );

  const handleFiltersChange = (next: SearchFilters) => {
    const nextScope = next.types?.length === 1 ? next.types[0] : null;
    setPage(0);
    writeParams(nextScope === activeScope ? next : filtersForSearchScope(next, nextScope), sortId);
  };

  // Tag chip on a result card → refine the current search by that tag.
  const handleTagRefine = (tag: string) => {
    const current = filters.tags ?? [];
    if (current.includes(tag)) return;
    handleFiltersChange({ ...filters, tags: [...current, tag] });
  };

  const handleScopeChange = useCallback(
    (scope: string | null) => {
      const next = filtersForSearchScope(filters, scope);
      const cfg = getTypeConfig(scope);
      const nextSort: SearchSortId =
        next.lat != null && next.lng != null && cfg.sorts.includes('distance')
          ? 'distance'
          : (cfg.sorts[0] ?? 'relevance');
      setPage(0);
      setViewMode(cfg.defaultView);
      writeParams(next, nextSort);
    },
    [filters, writeParams],
  );

  const handleClearAll = useCallback(() => {
    setPage(0);
    writeParams({}, 'relevance');
  }, [writeParams]);

  const handleSortChange = useCallback(
    (next: string) => {
      const s = next as SearchSortId;
      setPage(0);
      writeParams(filters, s);
      void trackSearchUx('facet_apply', { facet: 'sort', value: s, query });
    },
    [filters, query, writeParams],
  );

  const submitSearch = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    else params.delete('q');
    // A new query gets the city restriction again; "search everywhere" was
    // a choice about the previous one.
    params.delete('everywhere');
    setSearchParams(params);
  }, [searchQuery, searchParams, setSearchParams]);

  // Analytics only. The result card navigates itself through a real anchor
  // (`hrefForSearchResult`), so this must NOT also call `navigate()` — that
  // would push a second, identical history entry and make Back need two
  // presses. The route mapping that used to live here moved into
  // `hrefForSearchResult` so the card can render an href.
  const trackResultClick = useCallback(
    (result: SearchResult) => {
      trackClick({ type: result.type, id: result.objectID }, 'search', { query });
    },
    [trackClick, query],
  );
  // Overview clicks also record which section and row, so they stay
  // distinguishable from clicks in a flat list.
  const trackOverviewClick = useCallback(
    (result: SearchResult, section: string, position: number) => {
      trackClick({ type: result.type, id: result.objectID }, 'search', {
        query,
        view: 'overview',
        section,
        position,
      });
    },
    [trackClick, query],
  );

  // ── Inline AI ──────────────────────────────────────────────────────────
  const assistant = useAssistant();
  const openAsk = useCallback(() => {
    setAskOpen(true);
    const q = query.trim();
    if (q && assistant.messages.length === 0 && !assistant.pending) void assistant.send(q);
  }, [query, assistant]);

  const navigateToCard = useCallback(
    (card: AssistantCard) => {
      setAskOpen(false);
      navigate(
        hrefForEntity({
          type: card.type,
          slug: card.slug as string,
          id: card.objectID,
          title: card.title,
        }),
      );
    },
    [navigate],
  );

  const queryKey = resultsKey;
  const [resultPages, setResultPages] = useState<{
    key: string;
    pages: Record<number, SearchResult[]>;
  }>({ key: '', pages: {} });
  if (
    !loading &&
    !errorKind &&
    (resultPages.key !== queryKey || resultPages.pages[page] !== results)
  ) {
    setResultPages({
      key: queryKey,
      pages: { ...(resultPages.key === queryKey ? resultPages.pages : {}), [page]: results },
    });
  }

  const accumulated = useMemo(() => {
    if (resultPages.key !== queryKey) return [];
    const hits = new Map<string, SearchResult>();
    for (const result of Object.values(resultPages.pages).flat()) {
      const key = `${result.type}-${result.objectID}`;
      if (!hits.has(key)) hits.set(key, result);
    }
    return Array.from(hits.values());
  }, [queryKey, resultPages]);

  const hasMore = !errorKind && accumulated.length < totalHits;
  // A visible refinement keeps a place name in a venue title from becoming
  // a hidden filter. Require the city at a word boundary and a separate topic.
  const normalizedQuery = query
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const suggestedCity =
    activeScope === 'venue' && !filters.location && !geoActive && !loading
      ? Object.entries(facets?.city ?? {})
          .filter(
            ([city, count]) =>
              count > 0 &&
              normalizedQuery.endsWith(
                ` ${city
                  .toLowerCase()
                  .replace(/[^\p{L}\p{N}]+/gu, ' ')
                  .trim()}`,
              ),
          )
          .sort(([a], [b]) => b.length - a.length)[0]?.[0]
      : undefined;
  const activeFilterCount = countActiveFilters(filters);
  const hasRefinements =
    (supportsPrice && prefChips.length > 0) || !!suggestedCity || activeFilterCount > 0;
  const showInitialSkeleton = showOverview
    ? overview.loading && overview.groups.length === 0
    : loading && accumulated.length === 0;
  const isEmpty = showOverview ? overview.groups.length === 0 : accumulated.length === 0;
  const hasQuery = query.trim().length > 0;

  // Fire zero_results telemetry once when a real query lands with no hits.
  // Scope is read at fire time, not a trigger: a scope change alone must not re-fire.
  const trackZeroResults = useEffectEvent((q: string) => {
    void trackSearchUx('zero_results', { query: q, scope: activeScope || 'all' });
  });
  useEffect(() => {
    if (!query || query.trim().length < 2 || loading || tooShort) return;
    if (totalHits === 0 && !errorKind) trackZeroResults(query);
  }, [query, totalHits, loading, tooShort, errorKind]);

  const dymHit = useDidYouMean(
    query,
    query.trim().length >= 2 && !loading && !tooShort && totalHits === 0 && !errorKind,
  );

  // pb-4 on virtual rows preserves the inter-row gap (absolute rows don't
  // share a parent grid, so gap-y alone can't reach between them).
  const gridClass = 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pb-4';
  const listClass = 'flex flex-col gap-4 pb-4';
  const gridColumns = useGridColumns(GRID_BREAKPOINTS);

  return (
    <div className="relative">
      <PageContainer className="relative">
        <PageHeader
          title={t('search.resultsTitle', 'Search')}
          subtitle={
            loading && accumulated.length === 0
              ? t('search.searching', 'Searching…')
              : hasQuery
                ? t('search.resultsCount', {
                    defaultValue: '{{count, number}} results for "{{q}}"',
                    count: totalHits,
                    q:
                      query.length > MAX_HEADING_QUERY_LEN
                        ? query.slice(0, MAX_HEADING_QUERY_LEN) + '…'
                        : query,
                  })
                : activeFilterCount > 0
                  ? t('search.resultsCountPlain', {
                      defaultValue: '{{count, number}} results',
                      count: totalHits,
                    })
                  : undefined
          }
        >
          <form
            role="search"
            aria-label={t('search.resultsTitle', 'Search')}
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitSearch();
            }}
          >
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label={t('search.refine', 'Refine your search…')}
                placeholder={t('search.refine', 'Refine your search…')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <Button type="submit">{t('search.button', 'Search')}</Button>
          </form>
          {hasQuery && (cityFilter || filters.everywhere) && (
            <p className="mt-2 text-13 text-muted-foreground">
              {cityFilter
                ? t('search.cityOnly', {
                    defaultValue: 'Only results in {{city}}.',
                    city: cityFilter,
                  })
                : t('search.cityEverywhere', 'Showing results from everywhere.')}{' '}
              <button
                type="button"
                className="rounded-badge font-medium text-foreground underline"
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
          )}
        </PageHeader>

        {/* Filters panel — sticky card on desktop, bottom Sheet on mobile */}
        {showFilters && !isMobile && (
          <Card className="sticky mb-4" style={{ top: 16, zIndex: 10 }}>
            <SearchFiltersPanel
              filters={filters}
              onFiltersChange={handleFiltersChange}
              onClearAll={handleClearAll}
              facets={facets}
              filterKeys={config.filters}
            />
          </Card>
        )}
        {isMobile && (
          <Sheet open={showFilters} onOpenChange={setShowFilters}>
            <SheetContent side="bottom" style={{ maxHeight: '85dvh', overflowY: 'auto' }}>
              <SheetHeader>
                <SheetTitle>{t('search.filters', 'Filters')}</SheetTitle>
              </SheetHeader>
              <SearchFiltersPanel
                filters={filters}
                onFiltersChange={handleFiltersChange}
                onClearAll={handleClearAll}
                facets={facets}
                filterKeys={config.filters}
              />
            </SheetContent>
          </Sheet>
        )}

        {(hasQuery || activeFilterCount > 0) && (
          <>
            <SearchScopeChips
              activeScope={activeScope}
              onScopeChange={handleScopeChange}
              counts={scopeCounts}
            />

            {/* Only when it has something in it: an empty row pushed the first
                result ~60px further down on every search. */}
            {hasRefinements && (
              <div className="flex min-w-0 flex-col gap-2 py-2">
                {supportsPrice && (
                  <PreferenceChips
                    chips={prefChips}
                    onToggle={togglePrefChip}
                    onForget={forgetPrefChip}
                  />
                )}
                {suggestedCity && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-fit gap-2"
                    onClick={() => handleFiltersChange({ ...filters, location: suggestedCity })}
                  >
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {t('search.searchInCity', {
                      defaultValue: 'Search in {{city}}',
                      city: suggestedCity,
                    })}
                  </Button>
                )}
                <ActiveFilterChips filters={filters} onFiltersChange={handleFiltersChange} />
              </div>
            )}

            {/* Controls bar */}
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-y border-border-hairline py-2">
              <div className="flex items-center gap-2">
                {!showOverview && availableSorts.length > 1 && (
                  <Select value={effectiveSort} onValueChange={handleSortChange}>
                    <SelectTrigger className="w-[170px]" aria-label={t('search.sortBy', 'Sort')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="z-50">
                      {availableSorts.map((s) => {
                        const meta = SORT_META[s];
                        const publicationOrder = activeScope === 'news' || activeScope === 'milestone';
                        const label = publicationOrder && s === 'date_asc'
                          ? t('search.sort.oldestFirst', 'Oldest first')
                          : publicationOrder && s === 'date_desc'
                            ? t('search.sort.newestFirst', 'Newest first')
                            : t(meta.labelKey, meta.label);
                        const Icon = meta.Icon;
                        return (
                          <SelectItem key={s} value={s}>
                            <span className="inline-flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5" />
                              {label}
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!showOverview && (
                  <div
                    role="group"
                    aria-label={t('search.view', 'Result view')}
                    className="flex items-center gap-1"
                  >
                    {availableViews.map((v) => {
                      const meta = VIEW_META[v];
                      const Icon = meta.Icon;
                      return (
                        <Button
                          key={v}
                          variant={effectiveView === v ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => setViewMode(v)}
                          aria-label={t(meta.labelKey, meta.label)}
                          aria-pressed={effectiveView === v}
                          className="rounded-badge"
                        >
                          <Icon className="h-4 w-4" />
                        </Button>
                      );
                    })}
                  </div>
                )}
                <SavedSearchesMenu
                  currentQueryString={searchParams.toString()}
                  suggestedName={query}
                  onLoad={(qs) => setSearchParams(new URLSearchParams(qs))}
                />
                <Button variant="outline" size="sm" onClick={openAsk} className="gap-2">
                  <Sparkles className="h-4 w-4" />
                  {t('search.ask.title', 'Ask the guide')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowFilters((s) => !s)}
                  aria-expanded={showFilters}
                  className="gap-2"
                >
                  <Filter className="h-4 w-4" />
                  {t('search.filters', 'Filters')}
                  {activeFilterCount > 0 && (
                    <span className="text-muted-foreground">· {activeFilterCount}</span>
                  )}
                </Button>
              </div>
            </div>
          </>
        )}

        {/* Results */}
        {showInitialSkeleton ? (
          <PageLoadingState count={6} variant={effectiveView === 'grid' ? 'card' : 'list'} />
        ) : tooShort ? (
          <div className="flex flex-col items-center justify-center pb-12 pt-12 text-center">
            <Search className="mb-4 h-12 w-12 text-muted-foreground" />
            <h3 className="mb-2 text-lg font-semibold">{t('search.keepTyping', 'Keep typing')}</h3>
            <p className="text-muted-foreground">
              {t('search.minChars', 'Enter at least 2 characters to start searching.')}
            </p>
          </div>
        ) : isEmpty ? (
          <ZeroState
            query={query}
            errorKind={errorKind}
            error={error}
            hasFilters={activeFilterCount > 0}
            onRetry={() => void refetch()}
            dymTitle={(dymHit?.title || dymHit?.name) as string | undefined}
            onSuggest={(s) => {
              const params = new URLSearchParams(searchParams);
              params.set('q', s);
              params.delete('types');
              setSearchParams(params);
            }}
            onAsk={openAsk}
            onAdjustFilters={() => setShowFilters(true)}
            onBrowse={(p) => navigate(p)}
          />
        ) : showOverview ? (
          <div className={cn(loading && 'opacity-60 transition-opacity')} aria-busy={loading}>
            <SearchOverview
              groups={overview.groups}
              failedTypes={overview.failedTypes}
              onRetry={() => void overview.refetch()}
              query={query}
              onSeeAll={handleScopeChange}
              onActivate={trackOverviewClick}
              onTagClick={handleTagRefine}
              activeTags={filters.tags}
            />
          </div>
        ) : effectiveView === 'map' ? (
          <ResultsMapView key={queryKey} results={accumulated} />
        ) : effectiveView === 'calendar' ? (
          <div className={cn(loading && 'opacity-60 transition-opacity')} aria-busy={loading}>
            <SearchCalendarView results={accumulated} query={query} onActivate={trackResultClick} />
          </div>
        ) : (
          <div className={cn(loading && 'opacity-60 transition-opacity')} aria-busy={loading}>
            <VirtualizedGrid
              items={accumulated}
              columns={effectiveView === 'grid' ? gridColumns : 1}
              rowClassName={effectiveView === 'grid' ? gridClass : listClass}
              estimateRowHeight={effectiveView === 'grid' ? 380 : 130}
              itemKey={(r) => `${r.type}-${r.objectID}`}
              renderItem={(r) => (
                <SearchResultCard
                  result={r}
                  view={effectiveView === 'grid' ? 'grid' : 'list'}
                  query={query}
                  onActivate={trackResultClick}
                  onTagClick={handleTagRefine}
                  activeTags={filters.tags}
                />
              )}
            />
          </div>
        )}
        {!showOverview && accumulated.length > 0 && (
          <>
            {errorKind && (
              <div role="alert" className="flex flex-wrap items-center gap-4 py-4">
                <p>{error ?? t('search.error', 'Something went wrong')}</p>
                <Button variant="outline" onClick={() => void refetch()}>
                  {t('search.retry', 'Retry')}
                </Button>
              </div>
            )}
            <LoadMore
              hasMore={hasMore}
              loading={loading}
              onLoadMore={() => setPage((p) => p + 1)}
              resetKey={queryKey}
            />
          </>
        )}
      </PageContainer>

      <BackToTopButton />

      {/* Inline AI — right-side sheet */}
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
            onSelectCard={navigateToCard}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ZeroState({
  query,
  errorKind,
  error,
  dymTitle,
  onSuggest,
  onAsk,
  onAdjustFilters,
  onRetry,
  hasFilters,
  onBrowse,
}: {
  query: string;
  errorKind: 'unavailable' | 'client_error' | null;
  error: string | null;
  dymTitle?: string;
  onSuggest: (s: string) => void;
  onAsk: () => void;
  onAdjustFilters: () => void;
  onRetry: () => void;
  hasFilters: boolean;
  onBrowse: (path: string) => void;
}) {
  const { t } = useTranslation();
  const hasQuery = query.trim() !== '';

  if (!hasQuery && !hasFilters && !errorKind) {
    return (
      <Card className="p-6">
        <h3 className="mb-4 text-lg font-semibold">
          {t('search.trySearching', 'Try searching for…')}
        </h3>
        <div className="mb-6 flex flex-wrap gap-2">
          {SUGGESTED_SEARCHES.map((s) => (
            <Button key={s} variant="outline" size="sm" onClick={() => onSuggest(s)}>
              {s}
            </Button>
          ))}
        </div>
        <p className="mb-4 text-sm text-muted-foreground">
          {t('search.orBrowse', 'Or browse by category:')}
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { label: t('nav.venues', 'Venues'), path: '/venues' },
            { label: t('nav.events', 'Events'), path: '/events' },
            { label: t('nav.personalities', 'Personalities'), path: '/personalities' },
            { label: t('nav.news', 'News'), path: '/news' },
            { label: t('nav.places', 'Places'), path: '/places' },
            { label: t('header.nav.tags', 'Glossary'), path: '/tags' },
          ].map((c) => (
            <Button key={c.label} variant="ghost" size="sm" onClick={() => onBrowse(c.path)}>
              {c.label}
            </Button>
          ))}
        </div>
      </Card>
    );
  }

  if (errorKind) {
    return (
      <ErrorState
        title={
          errorKind === 'unavailable'
            ? t('search.unavailableTitle', 'Search is temporarily unavailable')
            : t('search.error', 'Something went wrong')
        }
        description={error ?? t('search.unavailableBody', "We've been notified.")}
        onRetry={onRetry}
        retryLabel={t('search.retry', 'Retry')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <EmptyState
        icon={Search}
        variant="filtered"
        title={
          hasQuery
            ? t('search.noResultsFor', 'No results found for "{{q}}"', { q: query })
            : t('search.noFilterResults', 'No results match these filters.')
        }
        description={t('search.tryDifferent', 'Try different keywords or ask the guide.')}
        primaryAction={{ label: t('search.ask.cta2', 'Ask the guide'), onClick: onAsk }}
        secondaryAction={{
          label: t('search.adjustFilters', 'Adjust filters'),
          onClick: onAdjustFilters,
        }}
      >
        {dymTitle && (
          <Button variant="link" onClick={() => onSuggest(dymTitle)}>
            {t('search.didYouMean', 'Did you mean "{{q}}"?', { q: dymTitle })}
          </Button>
        )}
      </EmptyState>
      <div className="rounded-container bg-muted/50 p-6 text-center">
        <p className="mb-4 text-sm text-muted-foreground">
          {t('search.orTry', 'Or try one of these:')}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {SUGGESTED_SEARCHES.map((s) => (
            <Button key={s} variant="outline" size="sm" onClick={() => onSuggest(s)}>
              {s}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
