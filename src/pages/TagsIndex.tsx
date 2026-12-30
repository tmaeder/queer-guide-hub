import { knowledgeFormat, articleByTerm } from '@/lib/knowledge/indexPolicy';
import {
  knowledgeSectionForCategory,
  isKnowledgeArticle,
  isPublishedKnowledgeEntry,
} from '@/config/knowledgeSections';
/**
 * /tags — the LGBTQ+ glossary index.
 *
 * What this replaces and why:
 *
 * The page here before was a "Resource Hub". It opened with the headline "Help
 * & resources.", then spent the whole first screen on a crisis-hotline strip
 * (a copy of /help), a topic-hub grid, and a support-organisation directory (a
 * copy of /organizations) — and hid the actual 3,700-term glossary behind a
 * COLLAPSED disclosure labelled "Browse all topics & search". The product was
 * the thing you had to click to find. Browsing and searching are the page now;
 * the duplicated crisis and organisation content is gone, and /help and
 * /organizations own it as they already did.
 *
 * Structure:
 *   compact masthead → [taxonomy rail | spine + A–Z + definitions]
 *   → end of line
 *
 * Two things worth knowing before editing:
 *
 * 1. **The category is in the PATH** (`/tags/c/:categorySlug`), not a query
 *    param. Three spellings of that filter used to coexist — `?cat=<name>`,
 *    `?category=<name>` and the path — reconciled by a 40-line effect that also
 *    flipped a view mode. The two query forms are now legacy inputs that
 *    resolve to a redirect (see tagsIndexState).
 * 2. **Everything derives from ONE indexing pass** (`entries`), memoized on the
 *    tag corpus alone. The old pipeline lowercased 3,700 names *and*
 *    descriptions on every keystroke, in two different places.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useCentralizedTags, useTagUsageCounts } from '@/hooks/useCentralizedTags';
import type { CategoryTreeNode, CentralizedTag } from '@/hooks/useCentralizedTags';
import { useTagAliasSearch } from '@/hooks/useTagAliasSearch';
import { useSafeMode } from '@/providers/SafeModeProvider';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useMeta } from '@/hooks/useMeta';
import { PageContainer, STICKY_RAIL_UNDER_HEADER } from '@/components/layout/PageContainer';
import { cn } from '@/lib/utils';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { getCategoryShortName } from '@/components/resources/categoryMeta';
import { CATEGORY_LINE_ORDER } from '@/lib/tags/categoryIdentity';
import { resolveTagGlyph } from '@/lib/tags/tagIconography';
import { redirectedCategorySlug } from '@/lib/tags/categorySlugRedirects';
import { GatedTagsNotice } from '@/components/tags/GatedTagsNotice';
import {
  applyTagsParams,
  compareTagsBy,
  hasActiveFilters,
  letterFor,
  parseTagsParams,
  serializeTagsParams,
  DEFAULT_TAGS_STATE,
  KIND_FILTER_MATCHES,
  MIN_SERVER_QUERY,
  type TagKindFilter,
  type TagSort,
  type TagUsageFilter,
  type TagView,
  type TagsIndexState,
} from '@/lib/tags/tagsIndexState';
import { TagsFilterSpine } from '@/components/tags/index/TagsFilterSpine';
import { KnowledgeCategoryRail as CategoryTreeRail } from '@/components/knowledge/KnowledgeCategoryRail';
import { TagAlphabetRail } from '@/components/tags/index/TagAlphabetRail';
import { TagResults } from '@/components/tags/index/TagResults';
import { FlagWall } from '@/components/tags/FlagWall';
import { KnowledgeCategoryReading } from '@/components/knowledge/KnowledgeCategoryReading';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { KnowledgeSectionIntro } from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_EDITORIAL, KNOWLEDGE_PHOTOS_BY_SECTION } from '@/config/knowledgeEditorial';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '@/config/knowledgeCategoryPhotos';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';

/** One pass over the corpus. Every filter afterwards is a field read. */
interface TagIndexEntry {
  tag: CentralizedTag;
  haystack: string;
  letter: string;
  parentName: string | null;
  /** The primary category's OWN slug — the taxonomy stop, which is what decides
   *  the term's glyph. Carried because `parentName` deliberately collapses a
   *  stop to its line, so it cannot tell the 46 stops apart. */
  stopSlug: string | null;
  categoryNames: (string | null | undefined)[];
}

export default function TagsIndex() {
  const { t } = useTranslation();
  const { categorySlug } = useParams<{ categorySlug: string }>();
  const navigate = useLocalizedNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { allTags, categoriesTree, loading, error } = useCentralizedTags();
  const { data: usageCounts = {} } = useTagUsageCounts();
  const safeMode = useSafeMode();
  const { affirmed, checking: checkingAgeAffirmation, affirm } = useAgeAffirmation();

  // ── URL state ───────────────────────────────────────────────────────────
  const resolveCategorySlug = useCallback(
    (value: string): string | null => {
      const lower = value.toLowerCase();
      for (const parent of categoriesTree) {
        if (parent.name === value || parent.slug?.toLowerCase() === lower) return parent.slug;
        const child = parent.children?.find(
          (c) => c.name === value || c.slug?.toLowerCase() === lower,
        );
        if (child) return child.slug;
      }
      // Retired v2 category. The tree stopped carrying these when 20261006150000
      // deleted them, so the live loop above can no longer resolve a legacy
      // `?cat=`/`?category=` link and `parseTagsParams` would hold the param
      // forever — the reader lands on an unfiltered glossary instead of the
      // category they asked for. categorySlugRedirects' own header says it
      // serves these params; this is the call that makes that true.
      //
      // Both spellings have to be tried: the map is keyed by SLUG, while
      // `?cat=` carries the display NAME ("Health & Wellness"), which is what
      // the page emitted when these links were minted. The slugify rule is the
      // one the v2 slugs were derived under, so "Body Types & Archetypes"
      // collapses the ampersand into the separator run and lands on
      // `body-types-archetypes`.
      return (
        redirectedCategorySlug(lower) ??
        redirectedCategorySlug(lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))
      );
    },
    [categoriesTree],
  );

  const defaultView: TagView = categorySlug ? 'list' : 'grid';
  const { state, changed, redirectTo } = parseTagsParams(
    searchParams,
    resolveCategorySlug,
    defaultView,
  );

  // A retired v2 category slug reaching the SPA (an in-app link, a bookmark
  // restored by the router, a ?cat= resolution) never touches Cloudflare, so
  // the 301s in public/_redirects cannot help it. Same map, client side.
  const retiredSlugTarget = redirectedCategorySlug(categorySlug);

  useEffect(() => {
    if (retiredSlugTarget) {
      const qs = searchParams.toString();
      navigate(`/tags/c/${retiredSlugTarget}${qs ? `?${qs}` : ''}`, { replace: true });
      return;
    }
    if (redirectTo) {
      navigate(redirectTo, { replace: true });
      return;
    }
    if (changed)
      setSearchParams(applyTagsParams(searchParams, state, defaultView), { replace: true });
    // `state` is derived from `searchParams`; including it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retiredSlugTarget, redirectTo, changed, searchParams]);

  // `state` is re-derived from the URL on every render, so it is a fresh object
  // each time and cannot be a dependency without making `patch` unstable (and
  // `JSON.stringify(state)` is not a dependency expression the lint rule
  // accepts). A ref is the honest version: the callback identity never changes,
  // and it always reads the current state at call time. Event handlers also
  // advance the ref immediately: URL navigation may not commit before the
  // next input event, and a rapid search must keep the kind just selected.
  // Written in an effect, never during render: a render-phase ref write makes
  // the React Compiler bail out of optimizing this whole component (it reported
  // both `react-hooks/refs` and, downstream, `preserve-manual-memoization` on
  // the `scope` memo below). The effect reconciles navigation and Back/Forward;
  // event-phase writes retain pending changes between router commits.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const patch = useCallback(
    (next: Partial<TagsIndexState>) => {
      const merged = { ...stateRef.current, ...next };
      stateRef.current = merged;
      setSearchParams((prev) => applyTagsParams(prev, merged, defaultView), {
        replace: true,
      });
    },
    [setSearchParams, defaultView],
  );

  // ── The single indexing pass ────────────────────────────────────────────
  const format = searchParams.get('format') ?? 'all';
  const { entries, byId, termCount } = useMemo(() => {
    const parentByChildId = new Map<string, string>();
    const subterms = new Map<string, string[]>();
    for (const child of allTags ?? []) {
      const parent = articleByTerm.get(child.slug);
      if (
        !parent ||
        !isPublishedKnowledgeEntry(child) ||
        (!affirmed &&
          (child.is_adult ||
            child.categories?.some(
              (c) => safeMode.isAdultCategory(c.name) || safeMode.isAdultCategory(c.parent_name),
            )))
      )
        continue;
      parentByChildId.set(child.id, parent);
      subterms.set(parent, [...(subterms.get(parent) ?? []), child.name, child.slug]);
    }
    const list: TagIndexEntry[] = (allTags ?? []).filter(isKnowledgeArticle).map((tag) => {
      const categoryNames = [
        ...(tag.categories?.map((c) => c.name) ?? []),
        ...(tag.categories?.map((c) => c.parent_name ?? null) ?? []),
      ];
      const primary = tag.categories?.find((c) => c.is_primary) ?? tag.categories?.[0];
      return {
        tag,
        haystack:
          `${tag.name} ${tag.slug} ${tag.description ?? ''} ${(subterms.get(tag.slug) ?? []).join(' ')}`.toLowerCase(),
        letter: letterFor(tag.name),
        parentName: primary?.parent_name ?? primary?.name ?? null,
        stopSlug: primary?.slug ?? null,
        categoryNames,
      };
    });
    const byId = new Map(list.map((e) => [e.tag.id, e]));
    const bySlug = new Map(list.map((e) => [e.tag.slug, e]));
    for (const [childId, slug] of parentByChildId) {
      const parent = bySlug.get(slug);
      if (parent) byId.set(childId, parent);
    }
    return {
      entries: list,
      byId,
      termCount: list.filter((e) => KIND_FILTER_MATCHES.concept.has(e.tag.entity_kind ?? 'concept'))
        .length,
    };
  }, [allTags, affirmed, safeMode]);

  // ── Category scope, from the path ───────────────────────────────────────
  const scope = useMemo(() => {
    if (!categorySlug) return null;
    const lower = categorySlug.toLowerCase();
    const parent = categoriesTree.find((c) => c.slug?.toLowerCase() === lower);
    // `id` is carried for the graph: get_tag_graph_data's p_category_filter is
    // typed `uuid`, so filtering it by name raises 22P02 and the graph shows an
    // error instead of a filtered network.
    if (parent) {
      return { id: parent.id, name: parent.name, isParent: true, node: parent as CategoryTreeNode };
    }
    // Resolved with `find`, not a `for` loop that returns from inside it: the
    // React Compiler cannot preserve manual memoization across an early return
    // out of a loop, and bailed on this whole component because of it.
    const owner = categoriesTree.find((p) =>
      p.children?.some((c) => c.slug?.toLowerCase() === lower),
    );
    const child = owner?.children?.find((c) => c.slug?.toLowerCase() === lower);
    if (owner && child) {
      return {
        id: child.id,
        name: child.name,
        isParent: false,
        parentName: owner.name,
        node: child,
      };
    }
    return null;
  }, [categorySlug, categoriesTree]);

  /** Safe mode + the explicit `?adult=1` opt-in. The index did NO safe-mode
   *  filtering at all before this, so 18+ terms sat in the grid for signed-out
   *  visitors while the detail page dutifully gated them. */
  const hideAdult = safeMode.enabled && !state.adult && !affirmed;

  const inScope = useCallback(
    (e: TagIndexEntry) => {
      if (!scope) return true;
      return e.categoryNames.some((n) => n === scope.name);
    },
    [scope],
  );

  const browseEntries = useMemo(
    () =>
      entries.filter((e) => {
        if (
          ['article', 'glossary', 'reference'].includes(format) &&
          knowledgeFormat(e.tag.slug) !== format
        )
          return false;
        const entityKind = e.tag.entity_kind ?? 'concept';
        // Proper names and places are not glossary content — never on the
        // public index. Place tags redirect to /city or /country.
        if (entityKind === 'person' || entityKind === 'place') return false;
        if (state.kind !== 'all' && !KIND_FILTER_MATCHES[state.kind].has(entityKind)) {
          return false;
        }
        if (hideAdult && (e.tag.is_adult || safeMode.shouldHide(e.categoryNames))) return false;
        return true;
      }),
    [entries, hideAdult, safeMode, state.kind, format],
  );

  const base = useMemo(() => browseEntries.filter(inScope), [browseEntries, inScope]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const parent of categoriesTree) {
      counts[parent.name] = 0;
      for (const child of parent.children ?? []) counts[child.name] = 0;
    }
    for (const entry of browseEntries) {
      for (const name of new Set(entry.categoryNames)) {
        if (name) counts[name] = (counts[name] ?? 0) + 1;
      }
    }
    return counts;
  }, [browseEntries, categoriesTree]);

  /** Letter counts reflect every filter EXCEPT the letter itself — otherwise
   *  picking B would grey out every other letter and strand the reader. */
  const letterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of base) {
      if (state.q.trim() && !e.haystack.includes(state.q.trim().toLowerCase())) continue;
      if (state.usage === 'used' && (usageCounts[e.tag.name] || 0) === 0) continue;
      if (state.usage === 'unused' && (usageCounts[e.tag.name] || 0) > 0) continue;
      counts[e.letter] = (counts[e.letter] ?? 0) + 1;
    }
    return counts;
  }, [base, state.q, state.usage, usageCounts]);

  const narrow = useCallback(
    (list: TagIndexEntry[]) =>
      list.filter((e) => {
        if (state.letter && e.letter !== state.letter) return false;
        if (state.usage === 'used' && (usageCounts[e.tag.name] || 0) === 0) return false;
        if (state.usage === 'unused' && (usageCounts[e.tag.name] || 0) > 0) return false;
        return true;
      }),
    [state.letter, state.usage, usageCounts],
  );

  const sortEntries = useCallback(
    (list: TagIndexEntry[]) => {
      const compare = compareTagsBy(state.sort, state.dir, usageCounts);
      return [...list].sort((a, b) => compare(a.tag, b.tag));
    },
    [state.sort, state.dir, usageCounts],
  );

  // ── Search ──────────────────────────────────────────────────────────────
  // The instant substring filter paints on the first keystroke; the alias RPC
  // catches what a substring structurally cannot ("NB" → "non-binary") and
  // lands in its OWN block below, never interleaved — a fuzzy trigram hit must
  // not look like a direct match.
  const query = state.q.trim().toLowerCase();
  const { hits: aliasHits, loading: searching } = useTagAliasSearch(state.q);

  const primaryResults = useMemo(() => {
    const matched = query ? base.filter((e) => e.haystack.includes(query)) : base;
    return sortEntries(narrow(matched));
  }, [base, query, narrow, sortEntries]);

  const aliasResults = useMemo(() => {
    if (query.length < MIN_SERVER_QUERY || !aliasHits.length) return [];
    const already = new Set(primaryResults.map((e) => e.tag.id));
    const scoped = new Set(base.map((e) => e.tag.id));
    const out: TagIndexEntry[] = [];
    for (const hit of aliasHits) {
      // Join back to the corpus by id: the RPC row carries no `categories[]`,
      // which the card label, the category scope and the adult filter all need.
      const entry = byId.get(hit.id);
      if (!entry || already.has(entry.tag.id) || !scoped.has(entry.tag.id)) continue;
      already.add(entry.tag.id);
      out.push(entry);
    }
    // An alias hit is a search result, not a filter bypass.
    return narrow(out);
  }, [aliasHits, query, primaryResults, base, byId, narrow]);

  const aliasIds = useMemo(
    () =>
      new Set(
        aliasHits.filter((h) => h.match_via === 'alias').map((h) => byId.get(h.id)?.tag.id ?? h.id),
      ),
    [aliasHits, byId],
  );

  // ── Presentation helpers ────────────────────────────────────────────────
  // One chokepoint for every view's glyph. Until 2026-10-10 this was
  // `lineForCategory(parentName)`, i.e. eight marks for 8,460 terms, with 2,415
  // of them sharing `consent`. `resolveTagGlyph` prefers the term's own
  // override, then its taxonomy stop, then the line, then its entity kind.
  const glyphFor = useCallback(
    (tag: CentralizedTag) => {
      const entry = byId.get(tag.id);
      return resolveTagGlyph({
        slug: tag.slug,
        stopSlug: entry?.stopSlug,
        parentName: entry?.parentName,
        entityKind: tag.entity_kind,
      });
    },
    [byId],
  );
  const categoryLabelFor = useCallback((tag: CentralizedTag) => {
    const primary = tag.categories?.find((c) => c.is_primary) ?? tag.categories?.[0];
    return primary ? getCategoryShortName(primary.name) : undefined;
  }, []);

  /** The graph filters by `tag_categories.id`, so the picker needs ids, not the
   *  display names the rail uses. Ordered by `parentOrder` via CATEGORY_LINES. */
  const graphCategories = useMemo(
    () =>
      CATEGORY_LINE_ORDER.map((line) => {
        const node = categoriesTree.find((c) => c.name === line.name);
        return node ? { id: node.id, name: getCategoryShortName(node.name) } : null;
      }).filter((c): c is { id: string; name: string } => c !== null),
    [categoriesTree],
  );

  const paramsSuffix = useMemo(() => {
    const qs = serializeTagsParams({ ...state, letter: null }, defaultView).toString();
    return qs ? `?${qs}` : '';
  }, [state, defaultView]);

  const title = scope ? getCategoryShortName(scope.name) : t('tags.hero.title', 'The glossary');
  useMeta({
    title: scope
      ? t('tags.meta.categoryTitle', '{{name}} — LGBTQ+ glossary', { name: scope.name })
      : t('tags.meta.title', 'LGBTQ+ glossary'),
    description: t(
      'tags.meta.description',
      'Browse and search {{count}} LGBTQ+ terms — identities, practices, history and community language, each linked to the venues, events, people and news that use it.',
      { count: termCount },
    ),
    canonicalPath: categorySlug ? `/tags/c/${categorySlug}` : '/tags',
  });

  if (loading) {
    return (
      <>
        <KnowledgeHeader
          section={knowledgeSectionForCategory(categorySlug)?.id}
          compact
          title={title}
        />
        <PageContainer>
          <TrackLoader label={t('tags.loading', 'Loading the glossary')} />
        </PageContainer>
      </>
    );
  }

  if (error) {
    return (
      <>
        <KnowledgeHeader
          section={knowledgeSectionForCategory(categorySlug)?.id}
          compact
          title={title}
        />
        <PageContainer>
          <div className="bg-muted rounded-container p-6" role="alert">
            <h2 className="font-sans font-bold tracking-tight text-headline">
              {t('tags.error', 'The glossary is down')}
            </h2>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 text-13 font-bold transition-colors hover:bg-foreground hover:text-background"
            >
              {t('tags.retry', 'Try again')}
            </button>
          </div>
        </PageContainer>
      </>
    );
  }

  const filtered = format !== 'all' || hasActiveFilters(state);
  const section = knowledgeSectionForCategory(categorySlug);
  const categoryTitle = scope ? t(`knowledge.categories.${categorySlug}`, scope.name) : title;
  const categoryDescription = scope?.node.description || section?.description || '';
  const categoryPhoto = scope
    ? (KNOWLEDGE_CATEGORY_PHOTOS[scope.node.slug] ??
      KNOWLEDGE_PHOTOS_BY_SECTION[section?.id ?? 'culture'])
    : KNOWLEDGE_PHOTOS_BY_SECTION.culture;
  const parentCategory =
    scope && !scope.isParent
      ? categoriesTree.find((category) => category.children.some((child) => child.id === scope.id))
      : undefined;
  const displayView = state.view;
  const filterControls = (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        {(['all', 'article', 'glossary', 'reference'] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === format}
            className="rounded-element border border-border-hairline px-4 py-2 text-13 font-semibold aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() =>
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.set('format', key);
                next.delete('letter');
                return next;
              })
            }
          >
            {t(
              'knowledge.formats.' + key,
              { all: 'All', article: 'Articles', glossary: 'Glossary', reference: 'Reference' }[
                key
              ],
            )}
          </button>
        ))}
      </div>
      <TagsFilterSpine
        contained
        q={state.q}
        onQ={(q) => patch({ q })}
        view={displayView}
        onView={(view: TagView) => patch({ view })}
        sort={state.sort}
        onSort={(sort: TagSort) => patch({ sort })}
        dir={state.dir}
        onDir={() => patch({ dir: state.dir === 'asc' ? 'desc' : 'asc' })}
        usage={state.usage}
        onUsage={(usage: TagUsageFilter) => patch({ usage })}
        kind={state.kind}
        onKind={(kind: TagKindFilter) => patch({ kind })}
      />
      {displayView !== 'graph' && (
        <TagAlphabetRail
          letter={state.letter}
          counts={letterCounts}
          onChange={(letter) => patch({ letter })}
          className={cn('mt-4', scope && 'text-foreground')}
        />
      )}
    </>
  );

  return (
    <>
      <KnowledgeHeader
        section={section?.id}
        compact
        intro={
          scope ? (
            <KnowledgeSectionIntro
              title={categoryTitle}
              introduction={
                scope.node.description ||
                (section
                  ? t(`knowledge.sections.${section.id}.description`, categoryDescription)
                  : categoryDescription)
              }
              photo={categoryPhoto}
              primary={{
                to: '#all-topics',
                label: t('knowledge.editorial.allTopics', 'Browse all topics'),
              }}
              secondary={
                section
                  ? {
                      to: section.to,
                      label: t(`knowledge.sections.${section.id}.label`, section.label),
                    }
                  : undefined
              }
            />
          ) : (
            <KnowledgeSectionIntro
              title={title}
              introduction={t(
                'knowledge.overview',
                'Queer identities, relationships, health, culture, people, history and rights. Choose a section or search for a topic.',
              )}
              photo={KNOWLEDGE_EDITORIAL.identity.feature.photo}
              primary={{
                to: '#all-topics',
                label: t('tags.spine.searchLabel', 'Search the glossary'),
              }}
              secondary={{ to: '/tags', label: t('knowledge.title', 'Knowledge') }}
            />
          )
        }
      />
      {scope && parentCategory && (
        <PageContainer className="py-0 md:py-0">
          <nav aria-label={t('knowledge.categoryNavigation', 'Category navigation')}>
            <LocalizedLink
              to={`/tags/c/${parentCategory.slug}${paramsSuffix}`}
              className="mt-4 inline-flex min-h-11 items-center gap-2 font-bold text-foreground underline underline-offset-4"
            >
              <TransitIcon name="arrow-left" size={18} />
              {t(`knowledge.categories.${parentCategory.slug}`, parentCategory.name)}
            </LocalizedLink>
          </nav>
        </PageContainer>
      )}
      {scope && !filtered && (
        <PageContainer className="pt-12 md:pt-16">
          <KnowledgeCategoryReading
            tags={sortEntries(base).map((entry) => entry.tag)}
            children={'children' in scope.node ? scope.node.children : []}
            photo={categoryPhoto}
          />
        </PageContainer>
      )}
      <PageContainer as="section" flush className="pb-16 md:pb-24">
        <div
          className={cn(
            'mt-8 grid grid-cols-1 gap-6 lg:gap-8',
            !scope && 'lg:grid-cols-[256px_minmax(0,1fr)]',
          )}
        >
          {!scope && (
            <>
              <CategoryTreeRail
                key={`desktop-${categorySlug ?? 'all'}`}
                tree={categoriesTree}
                activeSlug={categorySlug ?? null}
                paramsSuffix={paramsSuffix}
                counts={categoryCounts}
                className={cn('sticky hidden self-start lg:block', STICKY_RAIL_UNDER_HEADER)}
              />
              <CategoryTreeRail
                key={`mobile-${categorySlug ?? 'all'}`}
                tree={categoriesTree}
                activeSlug={categorySlug ?? null}
                paramsSuffix={paramsSuffix}
                counts={categoryCounts}
                orientation="horizontal"
                className="lg:hidden"
              />
            </>
          )}
          <div id="all-topics" className="min-w-0 scroll-mt-32">
            {scope && (
              <h2 className="mb-6 font-sans font-bold tracking-tight text-headline leading-tight md:text-display">
                {t('knowledge.editorial.allTopics', 'Browse all topics')}
              </h2>
            )}
            {/* The one sanctioned chromatic surface in the tag system — see
                FlagWall's header comment. */}
            {categorySlug?.toLowerCase() === 'symbols-flags' && <FlagWall />}

            {scope ? (
              <details
                key={categorySlug}
                open={filtered || searchParams.has('view') || undefined}
                className="rounded-panel bg-card p-4 text-foreground md:p-8"
              >
                <summary className="min-h-11 cursor-pointer py-2 font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground">
                  {t('tags.spine.searchLabel', 'Search the glossary')}
                </summary>
                <div className="mt-4">{filterControls}</div>
              </details>
            ) : (
              <div className="knowledge-section-search rounded-panel bg-card p-4 text-foreground md:p-8">
                {filterControls}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-4">
              {/* The visible "N terms" line is gone; the count survives for
                  screen readers only, as the live region it always was — a
                  count, never the grid. */}
              <p role="status" className="sr-only">
                {searching
                  ? t('tags.searching', 'Searching…')
                  : t('tags.count', '{{count}} terms', { count: primaryResults.length })}
              </p>
              {hideAdult && !checkingAgeAffirmation && (
                <button
                  type="button"
                  onClick={() => {
                    void affirm();
                    patch({ adult: true });
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-element bg-muted px-4 text-13 font-bold hover:bg-foreground hover:text-background"
                >
                  <TransitIcon name="eye" size={18} aria-hidden />
                  {t('tags.filter.includeAdult', 'Include 18+ terms')}
                </button>
              )}
              {filtered && (
                <button
                  type="button"
                  onClick={() => patch({ ...DEFAULT_TAGS_STATE, view: state.view })}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-element bg-muted px-4 text-13 font-bold hover:bg-foreground hover:text-background"
                >
                  <TransitIcon name="undo" size={18} aria-hidden />
                  {t('tags.filter.reset', 'Reset filters')}
                </button>
              )}
            </div>

            <div className="mt-6">
              {primaryResults.length === 0 && state.view !== 'graph' ? (
                <div className="bg-muted rounded-container p-6">
                  <h2 className="text-title font-bold">
                    {t('tags.empty.title', 'No terms match.')}
                  </h2>
                  <p className="mt-2 text-13 text-muted-foreground">
                    {t('tags.empty.description', 'Try a broader letter, line, or search.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => patch({ ...DEFAULT_TAGS_STATE, view: state.view })}
                    className="mt-4 min-h-11 rounded-element bg-foreground px-4 py-2 text-13 font-medium text-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {t('tags.filter.reset', 'Reset filters')}
                  </button>
                </div>
              ) : (
                <TagResults
                  paginated={Boolean(scope)}
                  view={displayView}
                  tags={primaryResults.map((e) => e.tag)}
                  glyphFor={glyphFor}
                  categoryLabelFor={categoryLabelFor}
                  aliasIds={aliasIds}
                  graphCategory={scope?.id ?? null}
                  graphCategories={graphCategories}
                />
              )}
            </div>

            {aliasResults.length > 0 && state.view !== 'graph' && (
              <section className="mt-12">
                <h2 className="font-sans font-bold tracking-tight text-headline leading-tight">
                  {t('tags.alias.heading', 'Also found under other names')}
                </h2>
                <p className="mt-1 text-13 text-muted-foreground">
                  {t(
                    'tags.alias.description',
                    'These match a synonym or a close spelling rather than the term itself.',
                  )}
                </p>
                <div className="mt-4">
                  <TagResults
                    paginated={Boolean(scope)}
                    view={displayView}
                    tags={aliasResults.map((e) => e.tag)}
                    glyphFor={glyphFor}
                    categoryLabelFor={categoryLabelFor}
                    aliasIds={aliasIds}
                  />
                </div>
              </section>
            )}

            {/* Only on the UNSCOPED, UNFILTERED index. `gated_tag_count()` is a
                whole-corpus number, so on a category stop or a search it would
                describe a set the reader is not looking at — and a confidently
                wrong count is worse than no notice. `hasActiveFilters`
                deliberately excludes `state.adult`, so "Include 18+ terms"
                keeps the notice and moves it from the safe-mode subset to the
                full count, which is the moment it becomes most informative. */}
            {!filtered && !scope && (
              <div className="mt-12">
                <GatedTagsNotice adultHidden={hideAdult} />
              </div>
            )}
          </div>
        </div>
      </PageContainer>
    </>
  );
}
