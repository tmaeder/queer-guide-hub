import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useSearchParams } from 'react-router';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { breadcrumbJsonLd } from '@/lib/breadcrumbJsonLd';
import {
  incrementArticleViews,
  useFeaturedNewsArticles,
  useNewsArticleTags,
  useNewsArticlesFeed,
  useNewsCategories,
  useNewsCategoryCounts,
  useNewsSources,
  useTrendingNewsTags,
} from '@/hooks/useNews';
import type { NewsCategory } from '@/hooks/useNews';
import { useNewsSearch, type NewsSearchFilters } from '@/hooks/useNewsSearch';
import { useEntityImageAssets } from '@/hooks/useEntityImageAssets';
import { useMeta } from '@/hooks/useMeta';
import { cleanAuthor } from '@/utils/htmlDecode';
import { NewsCard } from '@/components/news/NewsCard';
import { NewsFilters } from '@/components/news/NewsFilters';
import { NewsSearchInput } from '@/components/news/NewsSearchInput';
import { NewsSavedSearchesPanel } from '@/components/news/NewsSavedSearchesPanel';
import { ReadingHistoryPanel } from '@/components/news/ReadingHistoryPanel';
import { FollowedTagsRail } from '@/components/news/FollowedTagsRail';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EmptyState, LoadingTimeout, ErrorState } from '@/components/ui/EmptyState';
import { Newspaper, Grid3X3, List, SortAsc, Filter, Layers } from '@/components/icons';
import { useNewsStories } from '@/hooks/useNewsStories';
import { StoryCard } from '@/components/news/StoryCard';
import { fetchNamesByIds } from '@/hooks/usePageFetchers';
import type { Tables } from '@/integrations/supabase/types';
import { newsTagsForRight, rightFromNewsParam } from '@/lib/rights/rightsNews';
import { topicListLabel, type RightTopic } from '@/lib/rights/rightsCatalog';

type FeaturedArticle = Tables<'news_articles'> & { news_sources?: Tables<'news_sources'> };
import { StaggerGrid } from '@/components/animation/StaggerGrid';
import { useTranslation } from 'react-i18next';
import { newsCategoryLabel } from '@/lib/newsCategoryLabel';
import {
  PageContainer,
  PAGE_BLEED,
  PAGE_BLEED_GUTTER,
  STICKY_UNDER_HEADER,
} from '@/components/layout/PageContainer';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { useMotionTokens } from '@/lib/motion';

const ARTICLES_PER_PAGE = 24;

interface SortOption {
  value: string;
  label: string;
  key: string;
  field: string;
  order: 'asc' | 'desc';
}
const sortOptions: SortOption[] = [
  {
    value: 'date-desc',
    label: 'Latest',
    key: 'pages.news.sortLatest',
    field: 'published_at',
    order: 'desc',
  },
  {
    value: 'views-desc',
    label: 'Most read',
    key: 'pages.news.sortRead',
    field: 'views_count',
    order: 'desc',
  },
  {
    value: 'date-asc',
    label: 'Oldest',
    key: 'pages.news.sortOldest',
    field: 'published_at',
    order: 'asc',
  },
];

type ViewMode = 'grid' | 'list' | 'stories';

export default function NewsArchive() {
  const { t } = useTranslation();
  const { tweens } = useMotionTokens();
  const navigate = useLocalizedNavigate();
  const sources = useNewsSources();
  const categories = useNewsCategories();
  const { categoryCounts: categoryCountsFromHook, totalArticles } =
    useNewsCategoryCounts(categories);
  const featuredArticles = useFeaturedNewsArticles() as unknown as FeaturedArticle[];
  const trendingTags = useTrendingNewsTags();
  const incrementViews = incrementArticleViews;

  const {
    articles: searchHits,
    totalHits: searchTotalHits,
    nextPage: nextSearchPage,
    loading: searchLoading,
    error: searchError,
    searchArticles: runSemanticSearch,
    cancelSearch: cancelSemanticSearch,
    reset: resetSemanticSearch,
  } = useNewsSearch();

  const [historyOpen, setHistoryOpen] = useState(false);

  // ---- URL state (Group D) -------------------------------------------------
  // Filter, sort, view, search and pagination are all reflected in the
  // querystring so users can copy URLs, refresh, or use back/forward.
  const [searchParams, setSearchParams] = useSearchParams();
  const initialRight = rightFromNewsParam(searchParams.get('right'));
  const validViewModes: ViewMode[] = ['grid', 'list', 'stories'];
  const isViewMode = (v: string | null): v is ViewMode =>
    !!v && (validViewModes as string[]).includes(v);
  const validSorts = sortOptions.map((o) => o.value);
  const initialView: ViewMode = isViewMode(searchParams.get('view'))
    ? (searchParams.get('view') as ViewMode)
    : 'grid';
  const initialSort = validSorts.includes(searchParams.get('sort') ?? '')
    ? (searchParams.get('sort') as string)
    : 'date-desc';
  const initialPage = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const initialCategory = searchParams.get('category');
  const initialSearch = searchParams.get('q') ?? '';
  const initialFilters: Record<string, unknown> = {};
  if (initialRight) initialFilters.tags = [...newsTagsForRight(initialRight)];
  const sourceParam = searchParams.get('source');
  if (sourceParam) initialFilters.sourceId = sourceParam;
  // A byline link (`/news/all?author=<stored author>`) filters on the author
  // column exactly; `?q=<name>` matched the name anywhere in title or body.
  const authorParam = searchParams.get('author');
  if (authorParam) initialFilters.authorNames = [authorParam];
  if (searchParams.get('featured') === '1') initialFilters.featured = true;
  const dateFrom = searchParams.get('date_from');
  const dateTo = searchParams.get('date_to');
  if (dateFrom || dateTo) {
    initialFilters.dateRange = {
      ...(dateFrom ? { from: dateFrom } : {}),
      ...(dateTo ? { to: dateTo } : {}),
    };
  }
  const countryParam = searchParams.get('country');
  if (countryParam) initialFilters.countryIds = [countryParam];
  const cityParam = searchParams.get('city');
  if (cityParam) initialFilters.cityIds = [cityParam];
  // Seed the category too: sort, retry and the semantic search all rebuild
  // their request from currentFilters, and without it they dropped ?category=.
  if (initialCategory) initialFilters.category = initialCategory;

  const [viewMode, setViewMode] = useState<ViewMode>(initialView);
  const [sortBy, setSortBy] = useState(initialSort);
  const [quickSearch, setQuickSearch] = useState(initialSearch);
  const [showFilters, setShowFilters] = useState(false);
  const [currentFilters, setCurrentFilters] = useState<Record<string, unknown>>(initialFilters);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [activeCategory, setActiveCategory] = useState<string | null>(initialCategory);
  // The URL's filters are the FIRST request, so a deep link like
  // /news/all?category=politics&source=<id>&q=trump cold-loads its slice
  // instead of the unfiltered list followed by a correction.
  const { articles, loading, error, fetchArticles, refetch, loadingTimedOut } = useNewsArticlesFeed(
    () => {
      const opt = sortOptions.find((o) => o.value === initialSort);
      const f: Record<string, unknown> = {
        ...initialFilters,
        sortField: opt?.field || 'published_at',
        sortOrder: opt?.order || 'desc',
      };
      if (initialCategory) f.category = initialCategory;
      if (initialSearch) f.search = initialSearch;
      return f;
    },
  );
  const articleIds = useMemo(() => articles.map((a) => a.id as string), [articles]);
  const articleTags = useNewsArticleTags(articleIds);
  const [activeRight, setActiveRight] = useState<RightTopic | null>(initialRight);

  const {
    stories,
    heroArticles: storyHeroes,
    loading: storiesLoading,
  } = useNewsStories({ minArticles: 2, limit: 60 });

  // Write the canonical state back to the URL whenever it changes. We push for
  // explicit user actions (filter/sort/view/page) and replace for the search
  // input as the user types so back-button history isn't a flood of keystrokes.
  const writeUrl = useCallback(
    (opts?: { replace?: boolean }) => {
      const next = new URLSearchParams();
      if (viewMode !== 'grid') next.set('view', viewMode);
      if (sortBy !== 'date-desc') next.set('sort', sortBy);
      if (quickSearch) next.set('q', quickSearch);
      if (activeCategory) next.set('category', activeCategory);
      if (activeRight) next.set('right', activeRight.slug);
      if (currentPage > 1) next.set('page', String(currentPage));
      const f = currentFilters;
      if (typeof f.sourceId === 'string' && f.sourceId) next.set('source', f.sourceId);
      const authors = f.authorNames as string[] | undefined;
      if (authors?.length === 1) next.set('author', authors[0]);
      if (f.featured === true) next.set('featured', '1');
      const dr = f.dateRange as { from?: string; to?: string } | undefined;
      if (dr?.from) next.set('date_from', dr.from);
      if (dr?.to) next.set('date_to', dr.to);
      const cIds = f.countryIds as string[] | undefined;
      if (cIds?.length) next.set('country', cIds[0]);
      const ciIds = f.cityIds as string[] | undefined;
      if (ciIds?.length) next.set('city', ciIds[0]);
      setSearchParams(next, { replace: opts?.replace ?? false });
    },
    [
      viewMode,
      sortBy,
      quickSearch,
      activeCategory,
      activeRight,
      currentPage,
      currentFilters,
      setSearchParams,
    ],
  );

  // Push history entry for filter/sort/view/category/page changes.
  useEffect(() => {
    writeUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, sortBy, currentPage, activeCategory, currentFilters]);

  // Replace history entry as the user types in the quick-search box so the
  // back button doesn't have to walk through every keystroke.
  useEffect(() => {
    writeUrl({ replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickSearch]);

  const [cityNames, setCityNames] = useState<Record<string, string>>({});
  const [countryNames, setCountryNames] = useState<Record<string, string>>({});

  const sourcesMap = useMemo(() => {
    const map: Record<string, { id: string; name: string; url?: string }> = {};
    sources.forEach((s: { id: string; name: string; url?: string }) => {
      map[s.id] = s;
    });
    return map;
  }, [sources]);

  const categoriesMap = useMemo(() => {
    const map: Record<string, NewsCategory> = {};
    categories.forEach((c) => {
      map[c.slug] = c;
    });
    return map;
  }, [categories]);

  const activeCategoryName = activeCategory
    ? (categoriesMap[activeCategory]?.name ?? activeCategory)
    : null;
  const activeRightName = activeRight ? topicListLabel(activeRight, t) : null;
  // A byline link narrows the archive to one author; the page then names them.
  const authorNames = currentFilters.authorNames as string[] | undefined;
  const authorFilter = authorNames?.length === 1 ? authorNames[0] : null;
  const metaTitle = authorFilter
    ? `Articles by ${cleanAuthor(authorFilter)}`
    : activeRightName
      ? `${activeRightName} news archive`
      : activeCategoryName
        ? `${activeCategoryName} news archive`
        : 'News archive';
  const metaDescription = activeRightName
    ? `Browse current LGBTQ+ reporting about ${activeRightName.toLowerCase()} from around the world.`
    : activeCategoryName
      ? `Browse and filter all ${activeCategoryName.toLowerCase()} news from the LGBTQ+ community worldwide.`
      : 'Browse and filter all LGBTQ+ news and stories from around the world.';
  const breadcrumbSchema = breadcrumbJsonLd([
    { label: 'Home', href: '/' },
    { label: 'News', href: '/news' },
    ...(activeCategoryName
      ? [{ label: activeCategoryName, href: `/news/all?category=${activeCategory}` }]
      : []),
  ]);
  useMeta({
    title: metaTitle,
    description: metaDescription,
    canonicalPath: '/news/all',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: activeRightName
          ? `${activeRightName} News`
          : activeCategoryName
            ? `LGBTQ+ ${activeCategoryName} News`
            : 'LGBTQ+ News',
        description: metaDescription,
        url: activeRight
          ? `https://queer.guide/news/all?right=${activeRight.slug}`
          : activeCategory
            ? `https://queer.guide/news/all?category=${activeCategory}`
            : 'https://queer.guide/news',
        isPartOf: { '@type': 'WebSite', name: 'Queer Guide', url: 'https://queer.guide' },
      },
      ...(breadcrumbSchema ? [breadcrumbSchema] : []),
    ],
  });

  // Load city/country names
  useEffect(() => {
    if (articles.length === 0) return;
    const allCityIds = new Set<string>();
    const allCountryIds = new Set<string>();
    articles.forEach((a: { city_ids?: string[]; country_ids?: string[] }) => {
      (a.city_ids || []).forEach((id: string) => allCityIds.add(id));
      (a.country_ids || []).forEach((id: string) => allCountryIds.add(id));
    });
    const fetchNames = async () => {
      const [cities, countries] = await Promise.all([
        fetchNamesByIds('cities', Array.from(allCityIds)),
        fetchNamesByIds('countries', Array.from(allCountryIds)),
      ]);
      if (Object.keys(cities).length > 0) setCityNames(cities);
      if (Object.keys(countries).length > 0) setCountryNames(countries);
    };
    fetchNames();
  }, [articles]);

  const buildSearchFilters = useCallback(
    (filters: Record<string, unknown>): NewsSearchFilters => ({
      tags: filters.tags as string[] | undefined,
      dateRange: filters.dateRange as { from?: string; to?: string } | undefined,
      featured: filters.featured as boolean | undefined,
      category: filters.category as string | undefined,
      countryIds: filters.countryIds as string[] | undefined,
      cityIds: filters.cityIds as string[] | undefined,
      sourceIds: filters.sourceId
        ? [filters.sourceId as string]
        : (filters.sourceIds as string[] | undefined),
      language: filters.language as string | undefined,
      mediaType: filters.mediaType as string | undefined,
      sentiment: filters.sentiment as string | undefined,
      trustScoreMin: filters.trustScoreMin as number | undefined,
      authorNames: filters.authorNames as string[] | undefined,
    }),
    [],
  );

  useEffect(() => {
    const query = quickSearch.trim();
    resetSemanticSearch(query.length >= 2);
    if (query.length < 2) return;
    const timer = setTimeout(() => {
      void runSemanticSearch(query, buildSearchFilters(currentFilters), 0, sortBy);
    }, 300);
    return () => {
      clearTimeout(timer);
      cancelSemanticSearch();
    };
  }, [
    quickSearch,
    currentFilters,
    sortBy,
    buildSearchFilters,
    runSemanticSearch,
    cancelSemanticSearch,
    resetSemanticSearch,
  ]);

  const applyFiltersAndFetch = (filters: Record<string, unknown>, query = quickSearch) => {
    setCurrentFilters(filters);
    setCurrentPage(1);
    if (query.trim().length < 2) fetchArticles(filters);
  };

  const handleFiltersChange = (filters: Record<string, unknown>) => {
    const option = sortOptions.find((opt) => opt.value === sortBy);
    const filtersWithSort = {
      ...filters,
      ...(activeRight ? { tags: [...newsTagsForRight(activeRight)] } : {}),
      sortField: option?.field || 'published_at',
      sortOrder: option?.order || 'desc',
      ...(activeCategory ? { category: activeCategory } : {}),
    };
    applyFiltersAndFetch(filtersWithSort);
  };

  const handleQuickSearch = (value: string) => {
    setQuickSearch(value);
    setCurrentPage(1);
    if (value.trim().length < 2) {
      const option = sortOptions.find((opt) => opt.value === sortBy);
      applyFiltersAndFetch(
        {
          ...currentFilters,
          search: value || undefined,
          sortField: option?.field || 'published_at',
          sortOrder: option?.order || 'desc',
        },
        value,
      );
    }
  };

  const handleSortChange = (value: string) => {
    setSortBy(value);
    const option = sortOptions.find((opt) => opt.value === value);
    if (option) {
      applyFiltersAndFetch({
        ...currentFilters,
        sortField: option.field,
        sortOrder: option.order,
      });
    }
  };

  const handleCategoryClick = (slug: string | null) => {
    setActiveCategory(slug);
    setCurrentPage(1);
    const option = sortOptions.find((opt) => opt.value === sortBy);
    const filters = {
      ...currentFilters,
      category: slug || undefined,
      sortField: option?.field || 'published_at',
      sortOrder: option?.order || 'desc',
    };
    applyFiltersAndFetch(filters);
  };

  const handleViewArticle = (articleId: string) => {
    incrementViews(articleId);
  };

  const handleFilterByTag = (tag: string) => {
    setQuickSearch(tag);
    const option = sortOptions.find((opt) => opt.value === sortBy);
    applyFiltersAndFetch(
      {
        ...currentFilters,
        search: tag,
        sortField: option?.field || 'published_at',
        sortOrder: option?.order || 'desc',
      },
      tag,
    );
  };

  const handleFilterBySource = (sourceId: string) => {
    setQuickSearch('');
    setActiveCategory(null);
    const option = sortOptions.find((opt) => opt.value === sortBy);
    applyFiltersAndFetch(
      {
        ...currentFilters,
        sourceId,
        search: undefined,
        category: undefined,
        sortField: option?.field || 'published_at',
        sortOrder: option?.order || 'desc',
      },
      '',
    );
  };

  const handleFilterByCategory = (category: string) => {
    setActiveCategory(category);
    setCurrentPage(1);
    const option = sortOptions.find((opt) => opt.value === sortBy);
    applyFiltersAndFetch({
      ...currentFilters,
      category,
      search: undefined,
      sourceId: undefined,
      sortField: option?.field || 'published_at',
      sortOrder: option?.order || 'desc',
    });
  };

  const handleFilterByAuthor = (author: string) => {
    setQuickSearch(author);
    const option = sortOptions.find((opt) => opt.value === sortBy);
    applyFiltersAndFetch(
      {
        ...currentFilters,
        search: author,
        sortField: option?.field || 'published_at',
        sortOrder: option?.order || 'desc',
      },
      author,
    );
  };

  const getSortedArticles = () => {
    const option = sortOptions.find((opt) => opt.value === sortBy);
    if (!option) return articles;
    return [...articles].sort((a, b) => {
      let aVal, bVal;
      switch (option.field) {
        case 'published_at':
          aVal = new Date(a.published_at).getTime();
          bVal = new Date(b.published_at).getTime();
          break;
        case 'views_count':
          aVal = a.views_count || 0;
          bVal = b.views_count || 0;
          break;
        case 'title':
          aVal = a.title.toLowerCase();
          bVal = b.title.toLowerCase();
          break;
        default:
          return 0;
      }
      return option.order === 'asc' ? (aVal > bVal ? 1 : -1) : aVal < bVal ? 1 : -1;
    });
  };

  const searchInputRef = useRef<HTMLInputElement>(null);

  const clearAllFilters = () => {
    setQuickSearch('');
    setCurrentFilters({});
    setCurrentPage(1);
    setActiveCategory(null);
    setActiveRight(null);
    fetchArticles({});
  };

  const clearRightFilter = () => {
    setActiveRight(null);
    const next = { ...currentFilters, tags: undefined };
    applyFiltersAndFetch(next);
  };

  const handleResetAndFocus = () => {
    clearAllFilters();
    queueMicrotask(() => searchInputRef.current?.focus());
  };

  const sortOption = sortOptions.find((o) => o.value === sortBy);
  const hasActiveFilters =
    quickSearch ||
    activeCategory ||
    activeRight ||
    Object.keys(currentFilters).some((k) => currentFilters[k] !== undefined);

  const isSemanticSearch = quickSearch.trim().length >= 2;
  const sortedArticles = isSemanticSearch
    ? (searchHits as unknown as typeof articles)
    : getSortedArticles();
  const displayLoading = isSemanticSearch ? searchLoading && nextSearchPage === null : loading;
  const displayError = isSemanticSearch ? (nextSearchPage === null ? searchError : null) : error;
  /** Retry / Refresh re-run what is on screen. A bare fetchArticles() here
   *  replaced the request with an unfiltered one, so retrying a filtered
   *  archive silently showed the whole corpus. */
  const retry = () => {
    if (isSemanticSearch) {
      void runSemanticSearch(quickSearch.trim(), buildSearchFilters(currentFilters), 0, sortBy);
    } else {
      refetch();
    }
  };
  const displayLoadingTimedOut = !isSemanticSearch && loadingTimedOut;
  const displayTotal = isSemanticSearch ? searchTotalHits : totalArticles;

  // Load-More pattern: currentPage is the number of pages currently *visible* (cumulative).
  // Clicking "Load more" increments by 1 and grows the window — old articles stay rendered.
  const visibleCount = currentPage * ARTICLES_PER_PAGE;
  const paginatedArticles = isSemanticSearch
    ? sortedArticles
    : sortedArticles.slice(0, visibleCount);
  const hasMore = isSemanticSearch ? nextSearchPage !== null : sortedArticles.length > visibleCount;

  const visibleArticleIds = useMemo(() => {
    const ids = new Set<string>();
    for (const a of paginatedArticles as Array<{ id: string }>) ids.add(a.id);
    for (const a of featuredArticles) ids.add(a.id);
    for (const story of stories) if (story.hero_article_id) ids.add(story.hero_article_id);
    return Array.from(ids);
  }, [paginatedArticles, featuredArticles, stories]);
  const { assets: articleAssets } = useEntityImageAssets('news_article', visibleArticleIds);

  const handleLoadMore = () => {
    if (!isSemanticSearch) {
      setCurrentPage((p) => p + 1);
    } else if (nextSearchPage !== null && !searchLoading) {
      void runSemanticSearch(
        quickSearch.trim(),
        buildSearchFilters(currentFilters),
        nextSearchPage,
        sortBy,
      );
    }
  };

  // Per-tab badge counts come from `useNews` (separate count-only queries,
  // independent of the 200-row page slice). Fall back to a slice-derived count
  // until the count queries resolve so the tabs aren't empty on first paint.
  const categoryCounts = useMemo(() => {
    if (Object.keys(categoryCountsFromHook).length > 0) return categoryCountsFromHook;
    const counts: Record<string, number> = {};
    articles.forEach((a: { category?: string; category_canonical?: string | null }) => {
      const slug = a.category_canonical || a.category;
      if (slug && slug !== 'general') {
        counts[slug] = (counts[slug] || 0) + 1;
      }
    });
    return counts;
  }, [categoryCountsFromHook, articles]);

  // Show featured section on first page with no active category filter
  const showFeatured =
    currentPage === 1 &&
    !activeCategory &&
    !activeRight &&
    !quickSearch &&
    !hasActiveFilters &&
    featuredArticles.length > 0;

  const activeRightTags = activeRight ? newsTagsForRight(activeRight) : [];
  const filteredStories = activeRight
    ? stories.filter((story) =>
        story.top_tags.some((tag) =>
          activeRightTags.includes(
            tag
              .toLowerCase()
              .trim()
              .replace(/[^a-z0-9+]+/g, '-')
              .replace(/^-|-$/g, ''),
          ),
        ),
      )
    : stories;

  return (
    <div className="min-h-screen relative">
      <PageContainer flush className="relative pb-8">
        <header className="my-4 grid gap-6 rounded-panel bg-track-blue p-6 text-track-ring md:my-6 md:grid-cols-2 md:items-center md:gap-12 md:p-8">
          <div className={authorFilter ? 'md:col-span-2' : undefined}>
            <h1 className="font-display text-headline leading-tight md:text-display">
              {authorFilter
                ? t('pages.news.articlesByAuthor', 'Articles by {{author}}', {
                    author: cleanAuthor(authorFilter),
                  })
                : t('pages.news.archiveTitle', 'News archive')}
            </h1>
            {authorFilter ? (
              <p className="mt-2 max-w-reading text-inherit">
                {t(
                  'pages.news.authorArchiveLede',
                  'Reporting credited to this byline on Queer Guide.',
                )}{' '}
                <button
                  type="button"
                  onClick={() =>
                    applyFiltersAndFetch({ ...currentFilters, authorNames: undefined })
                  }
                  className="inline-flex min-h-11 items-center font-medium text-inherit underline underline-offset-4"
                >
                  {t('pages.news.showAllNews', 'Show all news')}
                </button>
              </p>
            ) : (
              <p className="mt-2 max-w-reading text-inherit">
                {t(
                  'pages.news.archiveLede',
                  'Read LGBTQ+ reporting from around the world or look up a story.',
                )}
              </p>
            )}
          </div>
          {!authorFilter && (
            <PublicPagePhoto
              slug="news/all"
              className="my-0 [&_img]:aspect-[8/5] [&_figcaption]:text-inherit"
            />
          )}
        </header>
        {/* Featured Section — single hero on page 1 with no filters. Secondary featured articles already appear in the grid below. */}
        {showFeatured && featuredArticles[0] && (
          <section className="mb-6" aria-labelledby="featured-stories-heading">
            <h2 id="featured-stories-heading" className="sr-only">
              {t('pages.news.featuredStory', 'Featured story')}
            </h2>
            <NewsCard
              article={featuredArticles[0]}
              variant="lead"
              mediaSide
              priority
              hideDate
              onViewArticle={handleViewArticle}
              sourcesMap={sourcesMap}
              categoriesMap={categoriesMap}
              tags={articleTags[featuredArticles[0].id] || []}
              imageAsset={articleAssets.get(featuredArticles[0].id)}
            />
          </section>
        )}

        {/* Category Tabs (sticky) */}
        {categories.length > 0 && (
          <div
            role="tablist"
            aria-label={t('pages.news.categoriesLabel', 'News categories')}
            className={`flex gap-2 mb-6 overflow-x-auto pb-2 sticky ${STICKY_UNDER_HEADER} z-20 sticky-glass border-b border-border-hairline ${PAGE_BLEED} ${PAGE_BLEED_GUTTER} pt-2`}
            style={{ scrollbarWidth: 'none' }}
          >
            <button
              type="button"
              role="tab"
              aria-current={activeCategory === null ? 'true' : undefined}
              aria-selected={activeCategory === null}
              className={`whitespace-nowrap rounded-element border text-xs font-medium px-4 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                activeCategory === null
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-transparent text-foreground border-border hover:bg-muted'
              }`}
              onClick={() => handleCategoryClick(null)}
            >
              {t('search.all', 'All')}
            </button>
            {categories.map((cat) => {
              const count = categoryCounts[cat.slug] || 0;
              const selected = activeCategory === cat.slug;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-current={selected ? 'true' : undefined}
                  aria-selected={selected}
                  className={`whitespace-nowrap rounded-element border text-xs font-medium px-4 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected
                      ? 'border-transparent'
                      : 'bg-transparent text-foreground border-border hover:bg-muted'
                  }`}
                  style={
                    selected
                      ? { backgroundColor: cat.color, color: 'hsl(var(--background))' }
                      : undefined
                  }
                  onClick={() => handleCategoryClick(cat.slug)}
                >
                  {newsCategoryLabel(t, cat.slug, cat.name)}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>
        )}

        {/* Quick Search & Controls. Deliberately NOT sticky: it used to pin at
            top-[44px], directly under the category tabs back when those pinned
            at 0 and the site header did not stick at all. Now that the header
            genuinely pins (60px) and the tabs sit below it (63px), a third
            pinned layer would hold ~186px — 23% of an 812px phone — before a
            single article is visible. The tabs are the scroll-status bar; this
            panel scrolls with the content. */}
        <div className="rounded-element p-4 mb-6 bg-surface-container">
          <div className="flex flex-col md:flex-row gap-4 md:items-center">
            <div className="flex items-center gap-2 flex-1 md:max-w-[26rem]">
              <NewsSearchInput
                inputRef={searchInputRef}
                value={quickSearch}
                onChange={handleQuickSearch}
                onClear={() => handleQuickSearch('')}
                placeholder={t('pages.news.searchPlaceholder', 'Semantic search articles…')}
              />
              <NewsSavedSearchesPanel
                currentQuery={quickSearch}
                currentFilters={currentFilters}
                onLoadSearch={(q, f) => {
                  setActiveRight(null);
                  setQuickSearch(q);
                  setActiveCategory(typeof f.category === 'string' ? f.category : null);
                  applyFiltersAndFetch(f, q);
                }}
                onOpenHistory={() => setHistoryOpen(true)}
              />
            </div>

            <div className="flex items-center gap-2 md:ml-auto">
              <Select value={sortBy} onValueChange={handleSortChange}>
                <SelectTrigger
                  style={{ width: 150 }}
                  aria-label={t('pages.news.sortLabel', 'Sort articles')}
                >
                  <SortAsc size={16} className="mr-2" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.key, option.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* View Mode — Grid + List only. Stories has its own link below. */}
              <div
                className="hidden md:flex items-center rounded-element p-1 bg-surface-container"
                role="group"
                aria-label={t('pages.news.viewMode', 'View mode')}
              >
                <Button
                  variant={viewMode === 'grid' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setViewMode('grid')}
                  style={{ height: 32, width: 32, padding: 0 }}
                  aria-label={t('search.viewMode.grid', 'Grid view')}
                  aria-pressed={viewMode === 'grid'}
                  title={t('marketplace.bar.grid', 'Grid')}
                >
                  <Grid3X3 size={16} />
                </Button>
                <Button
                  variant={viewMode === 'list' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setViewMode('list')}
                  style={{ height: 32, width: 32, padding: 0 }}
                  aria-label={t('search.viewMode.list', 'List view')}
                  aria-pressed={viewMode === 'list'}
                  title={t('marketplace.bar.list', 'List')}
                >
                  <List size={16} />
                </Button>
              </div>

              <Button
                variant={showFilters ? 'default' : 'outline'}
                onClick={() => setShowFilters(!showFilters)}
                style={{ display: 'flex', gap: 8 }}
                aria-label={t('pages.news.toggleFilters', 'Toggle filters')}
              >
                <Filter size={16} />
                <span className="hidden sm:inline">{t('pages.news.filters', 'Filters')}</span>
                {hasActiveFilters && (
                  <Badge
                    variant="secondary"
                    style={{ height: 20, width: 20 }}
                    className="ml-1 p-0 text-xs"
                  >
                    !
                  </Badge>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* Story collections link — replaces the in-grid stories view-mode toggle */}
        {viewMode !== 'stories' && filteredStories.length > 0 && (
          <div className="mb-6">
            <button
              type="button"
              onClick={() => setViewMode('stories')}
              className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-element"
            >
              <Layers size={14} />{' '}
              {t('pages.news.storyLink', 'Stories with several articles: {{n}}', {
                n: filteredStories.length,
              })}
            </button>
          </div>
        )}
        {viewMode === 'stories' && (
          <div className="mb-6">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-element"
            >
              ← Back to all articles
            </button>
          </div>
        )}

        {/* Active Filters Summary */}
        {hasActiveFilters && sortedArticles.length > 0 && (
          <div className="flex items-center justify-between mb-6 p-4 rounded-element bg-surface-container">
            <div className="flex items-center gap-2 flex-wrap">
              <Filter size={16} />
              <p className="text-sm text-muted-foreground">
                {t('pages.news.activeFilters', 'Active filters')}
              </p>
              {quickSearch && (
                <Badge variant="outline">
                  {t('pages.news.filterSearch', 'Search')}: {quickSearch}
                </Badge>
              )}
              {activeCategory && (
                <Badge variant="outline">
                  {t('pages.news.filterCategory', 'Category')}:{' '}
                  {newsCategoryLabel(
                    t,
                    activeCategory,
                    categoriesMap[activeCategory]?.name || activeCategory,
                  )}
                </Badge>
              )}
              {activeRight && (
                <Badge variant="outline" className="gap-2">
                  {t('pages.news.filterRight', 'Right')}: {topicListLabel(activeRight, t)}
                  <button
                    type="button"
                    onClick={clearRightFilter}
                    className="rounded-element text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t('pages.news.removeFilter', 'Remove {{name}} filter', {
                      name: topicListLabel(activeRight, t),
                    })}
                  >
                    ×
                  </button>
                </Badge>
              )}
              {currentFilters.sourceId && (
                <Badge variant="outline">
                  {t('pages.news.filterSource', 'Source')}:{' '}
                  {sourcesMap[currentFilters.sourceId as string]?.name ||
                    t('common.unknown', 'Unknown')}
                </Badge>
              )}
              {(currentFilters.authorNames as string[] | undefined)?.length === 1 && (
                <Badge variant="outline" className="gap-1">
                  {t('pages.news.filterAuthor', 'Author')}:{' '}
                  {(currentFilters.authorNames as string[])[0]}
                  <button
                    type="button"
                    onClick={() =>
                      applyFiltersAndFetch({ ...currentFilters, authorNames: undefined })
                    }
                    className="rounded-element text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t('pages.news.removeAuthorFilter', 'Remove author filter')}
                  >
                    ×
                  </button>
                </Badge>
              )}
              {sortBy !== 'date-desc' && (
                <Badge variant="outline">
                  {t('pages.news.sortBy', 'Sort')}:{' '}
                  {sortOption && t(sortOption.key, sortOption.label)}
                </Badge>
              )}
              {currentFilters.featured !== undefined && (
                <Badge variant="outline">{t('pages.news.filterFeatured', 'Featured only')}</Badge>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={clearAllFilters}
              aria-label={t('pages.news.clearAllFilters', 'Clear all filters')}
            >
              {t('pages.news.clearAll', 'Clear All')}
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {showFilters && (
            <div className="lg:col-span-1">
              <NewsFilters
                sources={sources}
                categories={categories}
                onFiltersChange={handleFiltersChange}
                trendingTags={trendingTags}
              />
              <FollowedTagsRail
                onFilterByTag={(tag) => {
                  handleFilterByTag(tag);
                }}
              />
            </div>
          )}

          <div className={showFilters ? 'lg:col-span-3' : 'lg:col-span-4'}>
            {/* Error and loading are mutually exclusive with the list. */}
            {displayError && !displayLoading ? (
              <ErrorState message={displayError} onRetry={retry} />
            ) : null}

            {!displayError && displayLoading && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <NewsCard key={i} loading />
                ))}
              </div>
            )}
            {!displayError && displayLoading && displayLoadingTimedOut && (
              <LoadingTimeout onRetry={retry} />
            )}

            {!displayLoading &&
              !displayError &&
              sortedArticles.length === 0 &&
              !hasMore &&
              (hasActiveFilters ? (
                <EmptyState
                  icon={Newspaper}
                  variant="filtered"
                  title={t('pages.news.filteredEmptyTitle', 'No news matches your filters')}
                  description={t(
                    'pages.news.filteredEmptyDescription',
                    'Try resetting your filters or exploring another topic.',
                  )}
                  mood="neutral"
                  activeFilters={[
                    ...(quickSearch
                      ? [
                          {
                            label: `${t('pages.news.filterSearch', 'Search')}: ${quickSearch}`,
                            onRemove: () => handleQuickSearch(''),
                          },
                        ]
                      : []),
                    ...(activeCategory
                      ? [
                          {
                            label: `${t('pages.news.filterCategory', 'Category')}: ${newsCategoryLabel(
                              t,
                              activeCategory,
                              categoriesMap[activeCategory]?.name || activeCategory,
                            )}`,
                            onRemove: () => handleCategoryClick(null),
                          },
                        ]
                      : []),
                    ...(activeRight
                      ? [
                          {
                            label: `${t('pages.news.filterRight', 'Right')}: ${topicListLabel(activeRight, t)}`,
                            onRemove: clearRightFilter,
                          },
                        ]
                      : []),
                    ...(currentFilters.sourceId
                      ? [
                          {
                            label: `${t('pages.news.filterSource', 'Source')}: ${sourcesMap[currentFilters.sourceId as string]?.name || t('common.unknown', 'Unknown')}`,
                            onRemove: () =>
                              applyFiltersAndFetch({ ...currentFilters, sourceId: undefined }),
                          },
                        ]
                      : []),
                    ...((currentFilters.authorNames as string[] | undefined)?.length
                      ? [
                          {
                            label: `${t('pages.news.filterAuthor', 'Author')}: ${(currentFilters.authorNames as string[]).join(', ')}`,
                            onRemove: () =>
                              applyFiltersAndFetch({ ...currentFilters, authorNames: undefined }),
                          },
                        ]
                      : []),
                    ...(currentFilters.featured !== undefined
                      ? [
                          {
                            label: t('pages.news.filterFeatured', 'Featured only'),
                            onRemove: () =>
                              applyFiltersAndFetch({ ...currentFilters, featured: undefined }),
                          },
                        ]
                      : []),
                  ]}
                  primaryAction={{
                    label: t('pages.news.resetFilters', 'Reset filters'),
                    onClick: handleResetAndFocus,
                    variant: 'default',
                  }}
                />
              ) : (
                <EmptyState
                  icon={Newspaper}
                  title={t('pages.news.emptyTitle', 'The newsroom is quiet')}
                  description={t(
                    'pages.news.emptyDescription',
                    'No stories right now. Check back soon.',
                  )}
                  mood="encouraging"
                  primaryAction={{
                    label: t('pages.news.refresh', 'Refresh'),
                    onClick: retry,
                  }}
                  secondaryAction={{
                    label: t('pages.news.emptyBrowseEvents', 'Browse events'),
                    onClick: () => navigate('/events'),
                  }}
                />
              ))}

            {!displayError &&
              (paginatedArticles.length > 0 || viewMode === 'stories') &&
              !(displayLoading && viewMode !== 'stories') && (
                <div className="flex flex-col gap-6">
                  {/* aria-live so screen readers hear filter result counts change */}
                  <p
                    className="text-sm text-muted-foreground"
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    {viewMode === 'stories'
                      ? t('pages.news.storyCount', 'Story collections: {{n}}', {
                          n: filteredStories.length,
                        })
                      : (() => {
                          // Prefer the active-category true total when known, then the
                          // global total. Fall back to the slice length until counts
                          // resolve. The slice is capped at 200 in useNews, so when
                          // we hit that cap we suffix "+" to be honest.
                          // A source or author filter narrows the list but not the
                          // global/category totals, so those would overstate it.
                          const narrowed =
                            !!currentFilters.sourceId ||
                            !!(currentFilters.authorNames as string[] | undefined)?.length;
                          const truth = narrowed
                            ? undefined
                            : isSemanticSearch
                              ? (displayTotal ?? undefined)
                              : (activeCategory && categoryCounts[activeCategory]) ||
                                (!activeCategory ? (displayTotal ?? undefined) : undefined);
                          const sliceLen = sortedArticles.length;
                          const totalForFilter = truth ?? sliceLen;
                          const isCapped = sliceLen >= 200 && truth === undefined;
                          const totalLabel = `${totalForFilter}${isCapped ? '+' : ''}`;
                          return [
                            t('pages.news.articleCount', 'Articles: {{n}}', { n: totalLabel }),
                            hasMore &&
                              t('pages.news.showingCount', 'showing {{n}}', {
                                n: paginatedArticles.length,
                              }),
                          ]
                            .filter(Boolean)
                            .join(' · ');
                        })()}
                  </p>

                  <AnimatePresence mode="wait" initial={false}>
                    {viewMode === 'stories' && (
                      <motion.div
                        key="stories"
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.98 }}
                        transition={tweens.fast}
                      >
                        {storiesLoading ? (
                          <PageLoadingState
                            count={3}
                            label={t('pages.news.loadingTopics', 'Loading stories')}
                          />
                        ) : filteredStories.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            {t(
                              'pages.news.noTopics',
                              'No multi-article stories yet. Check back as more coverage accumulates.',
                            )}
                          </p>
                        ) : (
                          <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                            {filteredStories.map((s) => (
                              <StoryCard
                                key={s.id}
                                story={s}
                                imageAsset={
                                  s.hero_article_id
                                    ? articleAssets.get(s.hero_article_id)
                                    : undefined
                                }
                                hero={
                                  s.hero_article_id ? storyHeroes[s.hero_article_id] : undefined
                                }
                              />
                            ))}
                          </StaggerGrid>
                        )}
                      </motion.div>
                    )}

                    {(viewMode === 'grid' || viewMode === 'list') && (
                      <motion.div
                        key={viewMode}
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.98 }}
                        transition={tweens.fast}
                      >
                        <StaggerGrid
                          className={
                            viewMode === 'grid'
                              ? 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'
                              : 'flex flex-col gap-4'
                          }
                          itemClassName={
                            viewMode === 'grid'
                              ? (index: number) => (index % 7 === 0 ? 'md:col-span-2' : '')
                              : undefined
                          }
                        >
                          {paginatedArticles.map((article, index) => (
                            <NewsCard
                              key={article.id}
                              article={article}
                              variant="editorial"
                              tone={
                                (
                                  [
                                    'blue',
                                    'paper',
                                    'yellow',
                                    'green',
                                    'paper',
                                    'ink',
                                    'pink',
                                  ] as const
                                )[index % 7]
                              }
                              mediaSide={viewMode === 'list' || index % 7 === 0}
                              density={viewMode === 'list' ? 'compact' : 'comfortable'}
                              onViewArticle={handleViewArticle}
                              onFilterByTag={handleFilterByTag}
                              onFilterBySource={handleFilterBySource}
                              onFilterByCategory={handleFilterByCategory}
                              onFilterByAuthor={handleFilterByAuthor}
                              cityNames={cityNames}
                              countryNames={countryNames}
                              sourcesMap={sourcesMap}
                              categoriesMap={categoriesMap}
                              tags={articleTags[article.id] || []}
                              imageAsset={articleAssets.get(article.id)}
                            />
                          ))}
                        </StaggerGrid>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            {hasMore && viewMode !== 'stories' && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-4">
                {isSemanticSearch && searchError && <p role="alert">{searchError}</p>}
                <Button
                  variant="outline"
                  onClick={handleLoadMore}
                  disabled={isSemanticSearch && searchLoading}
                >
                  {isSemanticSearch && searchLoading
                    ? t('common.loading', 'Loading…')
                    : isSemanticSearch && searchError
                      ? t('common.tryAgain', 'Try again')
                      : t('pages.news.loadMore', 'Load more articles')}
                </Button>
              </div>
            )}
          </div>
        </div>
      </PageContainer>
      <ReadingHistoryPanel open={historyOpen} onOpenChange={setHistoryOpen} />
    </div>
  );
}
