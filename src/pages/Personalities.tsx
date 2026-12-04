import {
  KnowledgeSectionIntro,
  KnowledgeSectionLinks,
} from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_SECTION_PHOTOS } from '@/config/knowledgeEditorial';
import { KnowledgeTopics } from '@/components/knowledge/KnowledgeTopics';
import { HUB_META } from '@/lib/seoMeta';
import { personalityProfessionLabel } from '@/lib/professionDisplay';
import { usePersonalityEditorial } from '@/hooks/usePersonalityEditorial';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Users, X } from '@/components/icons';

import { useMeta } from '@/hooks/useMeta';
import { useAuth } from '@/hooks/useAuth';
import {
  usePersonalities,
  useProfessionFacets,
  type PersonalityFilters,
} from '@/hooks/usePersonalities';
import {
  parseFilters,
  serializeFilters,
  ERAS,
  eraFromYears,
  type EraKey,
  type View,
} from '@/lib/personalitiesFilters';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { LoadMore } from '@/components/transit/LoadMore';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/button';
import { VirtualizedGrid } from '@/components/ui/VirtualizedGrid';
import { useGridColumns } from '@/components/ui/useGridColumns';

import {
  PersonalityCard,
  PersonalityCardSkeleton,
} from '@/components/personalities/PersonalityCard';
import { useEntityImageAssets } from '@/hooks/useEntityImageAssets';
import { PersonalitiesFiltersBar } from '@/components/personalities/PersonalitiesFiltersBar';
import { StickyLetterBar } from '@/components/ui/StickyLetterBar';
import { EditorialEntries } from '@/components/personalities/EditorialEntries';
import { CompetitionsLineKey } from '@/components/personalities/CompetitionsLineKey';
import { useCompetedInLabel } from '@/hooks/useCompetitions';
import { EraLine } from '@/components/personalities/EraLine';
import { PersonalitiesTimeline } from '@/components/personalities/PersonalitiesTimeline';
// Lazy: keeps the maplibre chunk off the default grid/timeline views
const PersonalitiesMap = lazy(() =>
  import('@/components/map/PersonalitiesMap').then((m) => ({ default: m.PersonalitiesMap })),
);
import { AddPersonalityDialog } from '@/components/personalities/AddPersonalityDialog';
import { LayoutGrid, Rows3, Map as MapIcon } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 24;

// pb-* preserves the inter-row gap between virtual rows.
const GRID_CLASS =
  'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-4 md:gap-6 pb-4 md:pb-6 [&>*]:min-w-0';
// Must mirror GRID_CLASS's breakpoint column counts (sm/md/lg).
const GRID_BREAKPOINTS = [
  { minWidth: 0, columns: 2 },
  { minWidth: 640, columns: 3 },
  { minWidth: 768, columns: 4 },
  { minWidth: 1024, columns: 5 },
];

const MAX_DEEP_LINK_PAGE = 50;

/** The three views, in tab order. `title` and the resolved label are what
 *  e2e selects on — changing either breaks personalities-views.spec.ts. */
const VIEW_TABS = [
  {
    key: 'grid',
    icon: LayoutGrid,
    labelKey: 'pages.personalities.view.grid',
    fallback: 'Grid',
    title: 'Grid view',
  },
  {
    key: 'timeline',
    icon: Rows3,
    labelKey: 'pages.personalities.view.timeline',
    fallback: 'Timeline',
    title: 'Timeline view',
  },
  {
    key: 'map',
    icon: MapIcon,
    labelKey: 'pages.personalities.view.map',
    fallback: 'Map',
    title: 'Map view',
  },
] as const satisfies ReadonlyArray<{ key: View; [k: string]: unknown }>;

function pageFromParams(params: URLSearchParams): number {
  const raw = params.get('page');
  if (!raw) return 1;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_DEEP_LINK_PAGE);
}

function activeFilterCount(f: PersonalityFilters): number {
  let c = 0;
  if (f.search) c++;
  if (f.profession) c++;
  if (f.is_living !== undefined) c++;
  if (f.featured_only) c++;
  if (f.verification_status) c++;
  if (f.name_starts_with) c++;
  if (f.exclude_adult === false) c++;
  if (typeof f.birth_year_min === 'number' || typeof f.birth_year_max === 'number') c++;
  if (f.tag) c++;
  if (f.competed_in) c++;
  return c;
}

export default function Personalities() {
  const gridColumns = useGridColumns(GRID_BREAKPOINTS);
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  useMeta({
    ...HUB_META['/personalities'],
    canonicalPath: '/personalities',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Notable LGBTQ+ Personalities',
      description: t(
        'pages.personalities.ui.metaDescription',
        'People connected to LGBTIQ history, culture and communities.',
      ),
      url: 'https://queer.guide/personalities',
      isPartOf: { '@type': 'WebSite', name: 'Queer Guide', url: 'https://queer.guide' },
    },
  });

  // Profession facets are loaded once and used to validate the URL `profession` param.
  const { facets: professionFacets } = useProfessionFacets(60);
  const validProfessions = useMemo(
    () => professionFacets.map((f) => f.profession),
    [professionFacets],
  );

  const [filters, setFilters] = useState<PersonalityFilters>(
    () => parseFilters(searchParams).filters,
  );
  const [view, setView] = useState<View>(() => parseFilters(searchParams).view);
  const initialPageRef = useRef<number>(pageFromParams(searchParams));
  // eslint-disable-next-line react-hooks/refs -- one-shot read of the initial-page ref during render to seed useState; ref value is never mutated after this.
  const [page, setPage] = useState(initialPageRef.current);

  const { personalities, totalCount, loading, error, hasMore, fetchPersonalities } =
    usePersonalities(false);

  const personalityIds = personalities.map((p) => p.id);
  const editorial = usePersonalityEditorial(personalityIds);
  const { assets: imageAssets } = useEntityImageAssets('personality', personalityIds);

  // Initial + filter-change fetch. Honors ?page=N on first mount by loading
  // N pages worth in a single Supabase range request, so deep links restore
  // the visible card set without forcing the user to re-scroll.
  useEffect(() => {
    const targetPage = initialPageRef.current;
    initialPageRef.current = 1; // only deep-link on the very first mount
    setPage(targetPage);
    fetchPersonalities(filters, {
      page: 1,
      pageSize: targetPage * PAGE_SIZE,
      append: false,
    });
    // Sync URL — serializeFilters from PR 1 + the page param from PR 5.
    const nextParams = serializeFilters(filters, { view, existingParams: searchParams });
    if (targetPage > 1) nextParams.set('page', String(targetPage));
    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filters.search,
    filters.profession,
    filters.is_living,
    filters.featured_only,
    filters.verification_status,
    filters.name_starts_with,
    filters.sortBy,
    filters.exclude_adult,
    filters.birth_year_min,
    filters.birth_year_max,
    filters.tag,
    filters.competed_in,
    view,
  ]);

  // React to browser back/forward (external URL changes)
  useEffect(() => {
    const { filters: fromUrl, view: viewFromUrl } = parseFilters(
      searchParams,
      validProfessions.length ? validProfessions : null,
    );
    const a = JSON.stringify(fromUrl);
    const b = JSON.stringify(filters);

    if (a !== b) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
      setFilters(fromUrl);
    }
    if (viewFromUrl !== view) {
      setView(viewFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Once facets load, re-validate the current `profession` against the allowlist
  // and rewrite the URL if it was stale (e.g. ?profession=Foo).
  useEffect(() => {
    if (!validProfessions.length) return;
    const { filters: cleaned, changed } = parseFilters(searchParams, validProfessions);

    if (changed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
      setFilters(cleaned);
      setSearchParams(serializeFilters(cleaned, { view, existingParams: searchParams }), {
        replace: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validProfessions]);

  const handleFiltersChange = useCallback((next: PersonalityFilters) => {
    setFilters((prev) => ({ ...prev, ...next }));
  }, []);

  const handleLetterChange = useCallback((letter: string | null) => {
    setFilters((prev) => ({ ...prev, name_starts_with: letter ?? undefined }));
  }, []);

  const clearAll = useCallback(() => {
    setFilters({ sortBy: 'featured' });
  }, []);

  const syncPageToUrl = useCallback(
    (n: number) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (n <= 1) next.delete('page');
          else next.set('page', String(n));
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const loadMoreManual = useCallback(async () => {
    const nextPage = page + 1;
    setPage(nextPage);
    await fetchPersonalities(filters, {
      page: nextPage,
      pageSize: PAGE_SIZE,
      append: true,
    });
    syncPageToUrl(nextPage);
  }, [page, filters, fetchPersonalities, syncPageToUrl]);

  const competedLabel = useCompetedInLabel(filters.competed_in);

  const hasAnyFilter = useMemo(() => activeFilterCount(filters) > 0, [filters]);

  const activeChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (filters.search) {
      chips.push({
        key: 'search',
        label: `"${filters.search}"`,
        onRemove: () => handleFiltersChange({ search: undefined }),
      });
    }
    if (filters.profession) {
      chips.push({
        key: 'profession',
        label: personalityProfessionLabel(filters.profession, t) || filters.profession,
        onRemove: () => handleFiltersChange({ profession: undefined }),
      });
    }
    if (filters.is_living === true) {
      chips.push({
        key: 'living',
        label: t('pages.personalities.ui.living', 'Living'),
        onRemove: () => handleFiltersChange({ is_living: undefined }),
      });
    }
    if (filters.is_living === false) {
      chips.push({
        key: 'historical',
        label: t('pages.personalities.ui.historical', 'Historical'),
        onRemove: () => handleFiltersChange({ is_living: undefined }),
      });
    }
    if (filters.name_starts_with) {
      chips.push({
        key: 'letter',
        label: t('pages.personalities.ui.letterFilter', { letter: filters.name_starts_with }),
        onRemove: () => handleFiltersChange({ name_starts_with: undefined }),
      });
    }
    if (filters.featured_only) {
      chips.push({
        key: 'featured',
        label: t('pages.personalities.ui.featuredOnly', 'Featured only'),
        onRemove: () => handleFiltersChange({ featured_only: undefined }),
      });
    }
    if (filters.exclude_adult === false) {
      chips.push({
        key: 'adult',
        label: t('pages.personalities.ui.includingAdult', 'Includes adult performers'),
        onRemove: () => handleFiltersChange({ exclude_adult: true }),
      });
    }
    const eraKey = eraFromYears(filters.birth_year_min, filters.birth_year_max);
    if (eraKey) {
      chips.push({
        key: 'era',
        label: t(`pages.personalities.eras.${eraKey}`, ERAS[eraKey].label),
        onRemove: () =>
          handleFiltersChange({ birth_year_min: undefined, birth_year_max: undefined }),
      });
    }
    if (filters.tag) {
      chips.push({
        key: 'tag',
        label: filters.tag,
        onRemove: () => handleFiltersChange({ tag: undefined }),
      });
    }
    if (filters.competed_in) {
      chips.push({
        key: 'competed',
        label: t('pages.personalities.competedIn.chip', {
          defaultValue: 'Competed in: {{name}}',
          name: competedLabel ?? filters.competed_in,
        }),
        onRemove: () => handleFiltersChange({ competed_in: undefined }),
      });
    }
    return chips;
  }, [filters, handleFiltersChange, competedLabel, t]);

  const activeEra = useMemo<EraKey | undefined>(
    () => eraFromYears(filters.birth_year_min, filters.birth_year_max),
    [filters.birth_year_min, filters.birth_year_max],
  );

  const handleEraSelect = useCallback((era: EraKey | undefined) => {
    if (!era) {
      setFilters((prev) => ({
        ...prev,
        birth_year_min: undefined,
        birth_year_max: undefined,
      }));
      return;
    }
    const { min, max } = ERAS[era];
    setFilters((prev) => ({ ...prev, birth_year_min: min, birth_year_max: max }));
  }, []);

  const handleProfessionSelect = useCallback((profession: string | undefined) => {
    setFilters((prev) => ({ ...prev, profession }));
  }, []);

  const loadedCount = personalities.length;

  return (
    <div className="relative">
      <KnowledgeHeader
        section="personalities"
        intro={
          <KnowledgeSectionIntro
            title={t('pages.personalities.title', 'Personalities')}
            introduction={t(
              'knowledge.editorial.personalities.introduction',
              'Meet the people shaping queer life. Explore their work, their stories and their place in history.',
            )}
            photo={KNOWLEDGE_SECTION_PHOTOS.personalities}
            primary={{
              to: '#people-directory',
              label: t('knowledge.editorial.personalities.browse', 'Explore the directory'),
            }}
            secondary={{
              to: '#all-topics',
              label: t('knowledge.editorial.allTopics', 'Browse all topics'),
            }}
          />
        }
      />
      <PageContainer className="relative space-y-8">
        <KnowledgeSectionLinks
          links={[
            {
              to: '#people-eras',
              label: t('pages.personalities.editorial.browseByEra', 'Browse by era'),
            },
            {
              to: '#people-directory',
              label: t('knowledge.editorial.personalities.browse', 'Explore the directory'),
            },
            { to: '#all-topics', label: t('knowledge.editorial.allTopics', 'Browse all topics') },
          ]}
        />
        <div id="people-directory" className="scroll-mt-24 rounded-panel bg-card p-4 md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-title font-bold">
                {t('pages.personalities.title', 'Personalities')}
              </h2>
              <p className="mt-2 max-w-reading text-body-lg leading-relaxed text-muted-foreground">
                {loading && totalCount === 0
                  ? t('pages.personalities.ledeLoading', 'Loading personalities…')
                  : t('pages.personalities.lede', {
                      defaultValue:
                        '{{count}} LGBTQ+ activists, artists, writers, athletes and historical icons.',
                      count: totalCount,
                    })}
              </p>
            </div>
            {user ? <AddPersonalityDialog onSuccess={() => window.location.reload()} /> : null}
          </div>
        </div>
        {/* NSFW visibility hint — surfaces the otherwise-hidden adult filter. */}
        <div className="knowledge-overview-tile rounded-panel bg-track-blue p-4 text-13 text-track-ring md:p-8">
          {filters.exclude_adult !== false ? (
            <>
              {t('pages.personalities.ui.hidingAdult', 'Hiding adult performers')} ·{' '}
              <button
                type="button"
                className="underline hover:no-underline"
                onClick={() => handleFiltersChange({ exclude_adult: false })}
              >
                {t('pages.personalities.ui.showAll', 'Show all')}
              </button>
            </>
          ) : (
            <>
              {t('pages.personalities.ui.includingAdult', 'Including adult performers')} ·{' '}
              <button
                type="button"
                className="underline hover:no-underline"
                onClick={() => handleFiltersChange({ exclude_adult: true })}
              >
                {t('pages.personalities.ui.hide', 'Hide')}
              </button>
            </>
          )}
        </div>

        {/* The P line. ALWAYS rendered — it is the page's spine, not editorial
            decoration, so unlike the block below it must survive a filter being
            applied. Inside EditorialEntries it unmounted on its own click. */}
        <section
          id="people-eras"
          className="mb-8 scroll-mt-24 rounded-panel bg-card p-4 md:p-8"
          aria-label={t('pages.personalities.editorial.browseByEra', 'Browse by era')}
        >
          <h2 className="mb-2 text-2xs font-bold uppercase tracking-label text-muted-foreground">
            {t('pages.personalities.editorial.browseByEra', 'Browse by era')}
          </h2>
          <EraLine activeEra={activeEra} onEraSelect={handleEraSelect} />
        </section>

        {/* Editorial entry points on the default view. */}
        {!hasAnyFilter && (
          <>
            <EditorialEntries
              activeProfession={filters.profession}
              onProfessionSelect={handleProfessionSelect}
            />
            <CompetitionsLineKey />
          </>
        )}

        <div className="mb-4 rounded-panel bg-card p-4 md:p-8">
          <PersonalitiesFiltersBar
            filters={filters}
            onFiltersChange={handleFiltersChange}
            trailing={
              /* Segmented switch, the same shape as the glossary's view switch.
                 The `role="tab"` / accessible-name contract is load-bearing —
                 e2e/personalities-views.spec.ts selects these by name and
                 asserts the `?view=` they write. */
              <div
                role="tablist"
                aria-label={t('pages.personalities.ui.viewMode', 'View mode')}
                className="flex shrink-0 gap-1 rounded-element bg-surface-container"
              >
                {VIEW_TABS.map(({ key, icon: Icon, labelKey, fallback }) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={view === key}
                    onClick={() => setView(key)}
                    className={cn(
                      'flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-element px-4 text-13 font-bold transition-colors',
                      view === key
                        ? 'bg-foreground text-background'
                        : 'text-muted-foreground hover:bg-surface-container-high hover:text-foreground',
                    )}
                    title={t(labelKey, fallback)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span className="hidden md:inline">{t(labelKey, fallback)}</span>
                  </button>
                ))}
              </div>
            }
          />
        </div>

        <StickyLetterBar letter={filters.name_starts_with ?? null} onChange={handleLetterChange} />

        {/* Active filter chips */}
        {activeChips.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
              {t('pages.personalities.active', 'Active:')}
            </p>
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1.5 bg-muted rounded-element px-2 py-1 text-13 font-bold"
              >
                {chip.label}
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={t('pages.personalities.ui.removeFilter', {
                    defaultValue: 'Remove {{label}}',
                    label: chip.label,
                  })}
                  className="inline-flex cursor-pointer items-center justify-center border-none bg-transparent p-0"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            <Button variant="ghost" size="sm" onClick={clearAll}>
              {t('pages.personalities.clearAll', 'Clear all')}
            </Button>
          </div>
        )}

        {/* Results toolbar — wrapped in a labelled <section> so the All
            personalities heading gives screen reader users a landmark to jump
            to (the page previously had H1 → H2 "Featured icons" → H3 cards
            with no H2 above the main grid). */}
        <h2 id="all-personalities-heading" className="sr-only">
          {t('pages.personalities.ui.allPeople', 'All personalities')}
        </h2>
        <div
          className="flex items-center justify-between mb-4"
          aria-labelledby="all-personalities-heading"
        >
          <p className="text-13 tabular-nums text-muted-foreground">
            {loading && personalities.length === 0
              ? t('pages.personalities.ui.loading', 'Loading…')
              : totalCount > 0
                ? t('pages.personalities.ui.showing', {
                    defaultValue: 'Showing {{loaded}} of {{total}}',
                    loaded: loadedCount.toLocaleString(i18n.language),
                    total: totalCount.toLocaleString(i18n.language),
                  })
                : t('pages.personalities.ui.noResults', 'No results')}
          </p>
        </div>

        {/* Error state */}
        {error && personalities.length === 0 && (
          <ErrorState
            message={t('pages.personalities.ui.loadFailed', 'Failed to load personality details')}
            onRetry={() =>
              fetchPersonalities(filters, { page: 1, pageSize: PAGE_SIZE, append: false })
            }
          />
        )}

        {/* Initial loading skeleton */}
        {loading && personalities.length === 0 && !error && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-4 md:gap-6">
            {Array.from({ length: 10 }).map((_, i) => (
              <PersonalityCardSkeleton key={i} />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && personalities.length === 0 && (
          <EmptyState
            icon={Users}
            title={t('pages.personalities.emptyTitle', 'No personalities match your filters')}
            description={t(
              'pages.personalities.emptyDescription',
              'Try clearing a filter or searching for a different name.',
            )}
            mood="encouraging"
          />
        )}

        {/* Results — grid or timeline */}
        {personalities.length > 0 && (
          <>
            {view === 'timeline' ? (
              <PersonalitiesTimeline personalities={personalities} />
            ) : view === 'map' ? (
              <Suspense
                fallback={
                  <div className="h-[600px] w-full animate-pulse rounded-container bg-muted" />
                }
              >
                <PersonalitiesMap personalities={personalities} />
              </Suspense>
            ) : (
              <VirtualizedGrid
                items={personalities}
                columns={gridColumns}
                rowClassName={GRID_CLASS}
                // Measured on the redesigned card at lg: 432px box + the 24px
                // row gap. The old 320 was tuned for the pre-rebrand card and
                // now under-estimates by a quarter, which makes the
                // virtualizer's scrollbar jump as rows measure in.
                estimateRowHeight={456}
                itemKey={(p) => p.id}
                renderItem={(p) => {
                  const asset = imageAssets.get(p.id);
                  return (
                    <PersonalityCard
                      personality={p}
                      editorial={editorial.get(p.id)}
                      optimizedUrl={asset?.optimized_url}
                      thumbnailUrl={asset?.thumbnail_url}
                    />
                  );
                }}
              />
            )}

            {/* autoLoadLimit={0} — button only. This page owns a `?page=N`
                deep-link contract (loadMoreManual syncs it), and its grid is
                virtualized, so an auto-load fired from an unmeasured mount
                frame both walks the URL forward and shifts the layout under
                whatever the reader is reaching for. */}
            <LoadMore
              hasMore={hasMore}
              loading={loading}
              autoLoadLimit={0}
              onLoadMore={loadMoreManual}
              resetKey={JSON.stringify(filters)}
              label={t('pages.personalities.loadMoreCount', 'Load more ({{count}} more)', {
                count: totalCount - loadedCount,
              })}
            />
          </>
        )}
        <div id="all-topics">
          <KnowledgeTopics section="personalities" queryParam="topic_q" groupParam="topic_group" />
        </div>
      </PageContainer>
    </div>
  );
}
