import { MARKETPLACE_DEPARTMENT_META } from '@/lib/seoMeta';
import { useMarketplaceTaxonomy } from '@/hooks/useMarketplaceTaxonomy';
import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMeta } from '@/hooks/useMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { MarketplaceMasthead } from '@/components/marketplace/MarketplaceMasthead';
import { FilterChip } from '@/components/transit/FilterChip';
import { TransitIcon } from '@/components/transit/TransitIcon';
import type { TransitIconName } from '@/components/transit/transitIconPaths';
import { fineIcon, groupIcon } from '@/lib/marketplaceCategoryMeta';
import { DeadEndTrack } from '@/components/transit/DeadEndTrack';
import { MarketplaceFilteredView } from '@/components/marketplace/MarketplaceFilteredView';
import { AttributeFacetGroups } from '@/components/marketplace/AttributeFacetGroups';
import { GuidesRail } from '@/components/guides/GuidesRail';
import { AdultContentGate } from '@/components/marketplace/AdultContentGate';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { isAdultCategorySlug, useAdultAcknowledgement } from '@/hooks/useAdultContent';
import {
  useMarketplaceSubcategoryGroupCounts,
  useMarketplaceTagFacets,
  useMarketplaceFineCounts,
} from '@/hooks/useMarketplaceQueries';
import {
  DEPARTMENT_GROUPS,
  DEPARTMENT_LABELS,
  GROUP_FINE,
  departmentOf,
  fineLabel,
} from '@/lib/marketplaceTaxonomy';
import { useMarketplaceLabels } from '@/components/marketplace/useMarketplaceLabels';
import { PageContainer } from '@/components/layout/PageContainer';
import { groupChipLabel } from '@/lib/marketplaceListingKind';
import type { MarketplaceFiltersInput } from '@/hooks/useMarketplace';

function prettify(slug: string): string {
  return slug.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Chip counts are dimmed INSIDE the label rather than beside it, and flip to
 * `text-background/70` when the chip fills — a muted foreground on an ink fill
 * is unreadable, which is what the previous hand-rolled chip did.
 */
function chipLabel(text: string, count: number, active: boolean, icon: TransitIconName) {
  return (
    <>
      <TransitIcon name={icon} size={16} className="shrink-0" />
      {text}{' '}
      <span className={active ? 'text-background/70' : 'text-muted-foreground'}>
        {count.toLocaleString()}
      </span>
    </>
  );
}

export default function MarketplaceCategory() {
  const taxonomyRevision = useMarketplaceTaxonomy();

  const { t } = useTranslation();
  const labels = useMarketplaceLabels();
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const subcategory = (slug ?? '').toLowerCase();

  // The route serves both grains: department umbrellas (apparel, intimacy, …) from
  // the browse tiles, and fine subcategory slugs (sex_toys, …) from legacy links.
  const isDepartment = subcategory in DEPARTMENT_LABELS;
  const name = isDepartment ? labels.department(subcategory) : prettify(subcategory);

  // 18+ state drives what the grid shows AND what the counts count — one source, so
  // a sub-tile / tag count always matches the grid it produces. Confirming the age
  // gate flips this on and the grid + counts refresh together (no more empty adult page).
  const { acknowledged } = useAdultAcknowledgement();
  const includeAdult = acknowledged;

  const activeGroup = searchParams.get('g') || '';
  const activeFine = searchParams.get('f') || '';
  // The page is ABOUT the group when one is chosen. Clicking "Tops" on the
  // categories index lands here with ?g=tops; the h1 used to stay "Apparel"
  // while the breadcrumb and the grid both said tops, so the heading named a
  // different set of listings from the one on screen.
  // A department's catch-all group shares its slug ("apparel" under Apparel)
  // and the vocabulary calls it "Clothing" — a chip that read as a sibling of
  // Tops and Bottoms while holding their leftovers. Name it for what it is.
  const labelOfGroup = (g: string) =>
    labels.english
      ? groupChipLabel(g, subcategory, labels.group(g), name)
      : g === subcategory
        ? t('marketplace.groups.rest', 'Other {{name}}', { name })
        : labels.group(g);
  const heading = isDepartment && activeGroup ? labelOfGroup(activeGroup) : name;
  const categoryGlyph = isDepartment
    ? fineIcon(activeFine, activeGroup, subcategory)
    : fineIcon(
        subcategory,
        Object.keys(GROUP_FINE).find((group) => GROUP_FINE[group].includes(subcategory)) ??
          subcategory,
        departmentOf(subcategory),
      );
  // Tag refinements live in ?tags= so a refined view is shareable / back-button
  // safe (they were useState-only before — invisible in the URL).
  const selectedTags = useMemo(
    () =>
      (searchParams.get('tags') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [searchParams],
  );

  // `undefined`, not `null`: on the legacy raw-slug branch there is no
  // department to scope to and `groupTiles` discards the result anyway, so the
  // fetch must be skipped. `null` now means "every department" (see the hook),
  // so passing it here would newly pull all 41 groups on every legacy page.
  const { data: groups, loading: groupsLoading } = useMarketplaceSubcategoryGroupCounts(
    isDepartment ? subcategory : undefined,
    includeAdult,
  );
  const { data: tagFacets, loading: facetsLoading } = useMarketplaceTagFacets(
    isDepartment ? subcategory : null,
    activeGroup || null,
    includeAdult,
  );
  const { data: fineCounts } = useMarketplaceFineCounts(
    isDepartment ? subcategory : null,
    activeGroup || null,
    includeAdult,
  );

  // Fine tiles only where the classifier has a ladder for the active group,
  // in the canonical display order; NULL-fine listings simply stay under the
  // group tile, so "All" is always present.
  const fineTiles = useMemo(() => {
    // Imported vocabulary bindings change with this external-store revision.
    void taxonomyRevision;

    if (!isDepartment || !activeGroup) return [];
    const counts = new Map(fineCounts.map((f) => [f.slug, f.count]));
    const order = GROUP_FINE[activeGroup] ?? [];
    return order
      .filter((f) => (counts.get(f) ?? 0) > 0)
      .map((f) => ({ slug: f, count: counts.get(f) ?? 0 }));
  }, [fineCounts, isDepartment, activeGroup, taxonomyRevision]);

  // Order groups by the department's canonical display order; keep only non-empty.
  const groupTiles = useMemo(() => {
    // Imported vocabulary bindings change with this external-store revision.
    void taxonomyRevision;

    if (!isDepartment) return [];
    const counts = new Map(groups.map((g) => [g.slug, g.count]));
    const order = DEPARTMENT_GROUPS[subcategory] ?? [];
    const ordered = order.filter((g) => (counts.get(g) ?? 0) > 0);
    const extras = groups.map((g) => g.slug).filter((g) => !order.includes(g));
    return [...ordered, ...extras].map((g) => ({ slug: g, count: counts.get(g) ?? 0 }));
  }, [groups, isDepartment, subcategory, taxonomyRevision]);

  const tagNames = new Map(tagFacets.map((f) => [f.slug, f.name] as const));

  // "1,234 listings in Tops, Bottoms, Outerwear and 6 more." Counts follow
  // the same 18+ state as the chips and the grid.
  let scopeLine: string | null = null;
  if (isDepartment && !activeGroup && groupTiles.length >= 2) {
    const total = groupTiles.reduce((n, g) => n + g.count, 0);
    const named = groupTiles.slice(0, 3).map((g) => labels.inline(labelOfGroup(g.slug)));
    const more = groupTiles.length - named.length;
    const list =
      more > 0
        ? t('marketplace.category.andMoreTypes', {
            count: more,
            list: named.join(', '),
            defaultValue: '{{list}} and {{count}} more types',
          })
        : named.join(', ');
    scopeLine = t('marketplace.categoryScope', '{{total}} listings: {{list}}.', {
      total: total.toLocaleString(),
      list,
    });
  }

  const setGroup = (g: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (g) next.set('g', g);
        else next.delete('g');
        next.delete('f'); // a fine tier belongs to its group
        return next;
      },
      { replace: true },
    );
  };

  const setFine = (f: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (f) next.set('f', f);
        else next.delete('f');
        return next;
      },
      { replace: true },
    );
  };

  const toggleTag = (tagSlug: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const current = (next.get('tags') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const updated = current.includes(tagSlug)
          ? current.filter((s) => s !== tagSlug)
          : [...current, tagSlug];
        if (updated.length) next.set('tags', updated.join(','));
        else next.delete('tags');
        return next;
      },
      { replace: true },
    );
  };

  const filters: MarketplaceFiltersInput = {
    ...(isDepartment
      ? {
          department: subcategory,
          ...(activeGroup ? { subcategoryGroup: activeGroup } : {}),
          ...(activeFine ? { subcategoryFine: activeFine } : {}),
        }
      : { subcategory }),
    includeAdult,
    ...(selectedTags.length ? { tags: selectedTags } : {}),
  };

  const departmentMeta = MARKETPLACE_DEPARTMENT_META[`/marketplace/category/${subcategory}`];
  useMeta({
    title:
      !activeGroup && !activeFine && departmentMeta
        ? departmentMeta.title
        : heading
          ? `${heading} — Marketplace`
          : 'Marketplace category',
    description: departmentMeta?.description ?? `Browse ${name || 'this category'} on Queer Guide.`,
    noIndex: !departmentMeta,
    canonicalPath: subcategory ? `/marketplace/category/${subcategory}` : undefined,
  });

  useBreadcrumbs(
    subcategory
      ? activeGroup
        ? [
            { label: t('breadcrumb.marketplace', 'Marketplace'), href: '/marketplace' },
            { label: name, href: `/marketplace/category/${subcategory}` },
            { label: labelOfGroup(activeGroup) },
          ]
        : [
            { label: t('breadcrumb.marketplace', 'Marketplace'), href: '/marketplace' },
            { label: name },
          ]
      : null,
  );

  if (!subcategory) {
    return (
      <PageContainer>
        <h1 className="font-display text-display leading-[0.95]">
          {t('marketplace.category.notFound', 'No such category.')}
        </h1>
        <p className="mt-4 max-w-reading text-body-lg text-muted-foreground">
          {t('marketplace.category.notFoundHint', 'That category does not exist on this line.')}
        </p>
        <DeadEndTrack className="mt-10" label={t('common.unknown', 'Unknown')} type="marketplace" />
        <div className="mt-8">
          <Button asChild>
            <LocalizedLink to="/marketplace/categories" className="no-underline">
              {t('marketplace.allCategories', 'All categories')}
            </LocalizedLink>
          </Button>
        </div>
      </PageContainer>
    );
  }

  return (
    <div className="min-h-screen">
      <MarketplaceMasthead
        size="page"
        backTo={{
          label: t('marketplace.allCategories', 'All categories'),
          to: '/marketplace/categories',
        }}
        eyebrow={
          heading !== name
            ? `${t('breadcrumb.marketplace', 'Marketplace')} · ${name}`
            : t('breadcrumb.marketplace', 'Marketplace')
        }
        title={heading}
        glyph={categoryGlyph}
        // A scope line built from this department's own product types, so
        // it differs per page (the old lede was one sentence on every page).
        lede={
          isDepartment && !activeGroup ? (
            <span className="block min-h-[3lh] sm:min-h-[2lh]">
              {scopeLine ?? <span aria-hidden="true">{'\u00a0'}</span>}
            </span>
          ) : undefined
        }
        // The count lives in MarketplaceFilteredView's own swatch row below,
        // where it tracks the group + tag chips. Repeating it here would show
        // two different numbers the moment a chip is pressed.
        count={null}
      />

      <PageContainer>
        {/* One scrolling line on phones. Wrapped, Apparel's ten chips took
            five rows (~230px) before the facets and the grid. The row bleeds to
            the screen edge so a chip cut off there reads as "more this way". */}
        {isDepartment && (
          <div className="mb-4 min-h-20" aria-busy={groupsLoading}>
            {(groupsLoading || groupTiles.length > 1) && (
              <p className="mb-2 text-2xs font-bold uppercase tracking-label text-muted-foreground">
                {t('marketplace.category.productType', 'Product type')}
              </p>
            )}
            {(groupsLoading || groupTiles.length > 1) && (
              <div
                className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 no-scrollbar sm:mx-0 sm:px-0"
                aria-label={t('marketplace.category.filterByType', 'Filter by product type')}
              >
                <FilterChip
                  active={!activeGroup}
                  label={t('marketplace.category.all', 'All')}
                  onClick={() => setGroup('')}
                />
                {groupTiles.map((g) => (
                  <FilterChip
                    key={g.slug}
                    active={activeGroup === g.slug}
                    label={chipLabel(
                      labelOfGroup(g.slug),
                      g.count,
                      activeGroup === g.slug,
                      groupIcon(g.slug, subcategory),
                    )}
                    onClick={() => setGroup(g.slug)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* The second level sits in an inset panel so it reads as nested
            under the chosen category, not as a continuation of it. */}
        {isDepartment && activeGroup && fineTiles.length > 1 && (
          <div className="mb-4 rounded-container bg-muted p-4">
            <p className="mb-2 text-2xs font-bold uppercase tracking-label text-muted-foreground">
              {labelOfGroup(activeGroup)}
            </p>
            <div
              className="flex gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible"
              aria-label={t('marketplace.category.filterFurther', 'Filter further')}
            >
              <FilterChip
                active={!activeFine}
                label={t('marketplace.category.all', 'All')}
                onClick={() => setFine('')}
              />
              {fineTiles.map((f) => (
                <FilterChip
                  key={f.slug}
                  active={activeFine === f.slug}
                  label={chipLabel(
                    fineLabel(f.slug),
                    f.count,
                    activeFine === f.slug,
                    fineIcon(f.slug, activeGroup, subcategory),
                  )}
                  onClick={() => setFine(f.slug)}
                />
              ))}
            </div>
          </div>
        )}

        {isDepartment && (
          <div className="mb-4 min-h-[72px]" aria-busy={facetsLoading}>
            {(facetsLoading || tagFacets.length > 0) && (
              <p className="mb-2 text-2xs font-bold uppercase tracking-label text-muted-foreground">
                {t('marketplace.category.refine', 'Refine')}
              </p>
            )}
            <AttributeFacetGroups
              className="[&>div]:flex-nowrap [&>div]:overflow-x-auto [&>div]:no-scrollbar"
              department={subcategory}
              facets={tagFacets}
              selected={selectedTags}
              onToggle={toggleTag}
            />
          </div>
        )}

        {selectedTags.length > 0 && (
          <div
            className="mb-4 flex flex-wrap items-center gap-2"
            aria-label={t('marketplace.category.selectedFilters', 'Selected filters')}
          >
            <span className="text-13 text-muted-foreground">
              {t('marketplace.selectedFilters', 'Filtered by')}
            </span>
            {selectedTags.map((slug) => (
              <FilterChip
                key={slug}
                active
                label={
                  <>
                    <span className="sr-only">{t('marketplace.removeFilter', 'Remove')} </span>
                    {labels.tag(slug, tagNames.get(slug) ?? prettify(slug.replace(/^[a-z]+-/, '')))}
                    <span aria-hidden="true"> ×</span>
                  </>
                }
                onClick={() => toggleTag(slug)}
              />
            ))}
            <button
              type="button"
              className="rounded-badge text-13 font-bold underline underline-offset-4"
              onClick={() =>
                setSearchParams(
                  (prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete('tags');
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              {t('marketplace.clearFilters', 'Clear filters')}
            </button>
          </div>
        )}

        <MarketplaceFilteredView
          filters={filters}
          emptyTitle={t('marketplace.category.empty', 'No {{name}} listings yet.', {
            name: labels.inline(heading),
          })}
          emptyAction={{
            label: t('marketplace.category.browseDepartments', 'Browse all departments'),
            to: '/marketplace/categories',
          }}
        />

        {/* Where the generated shortlists moved to. On the hub they restated
            the Departments grid directly above them; here a shortlist of THIS
            department is the editorial layer over the grid the reader is
            already looking at. Self-hides — most departments have no shortlist
            (two were held by the generating job for thin or badly-framed
            pools), and this rail deliberately does NOT pass `alwaysRender`:
            the hub rail is the load-bearing path into /guides, this one is
            not. */}
        {isDepartment && (
          <GuidesRail
            title={t('marketplace.category.guides', '{{name}} guides', { name })}
            filters={{ entityType: 'marketplace', department: subcategory, limit: 3 }}
          />
        )}
      </PageContainer>
      <AdultContentGate active={isAdultCategorySlug(subcategory)} fallbackPath="/marketplace" />
    </div>
  );
}
