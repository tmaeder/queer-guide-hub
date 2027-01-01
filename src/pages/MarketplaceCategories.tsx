import { packPhotoGrid, fitPhotoStrip } from '@/components/ui/photoGrid';
import { useMarketplaceTaxonomy } from '@/hooks/useMarketplaceTaxonomy';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeta } from '@/hooks/useMeta';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { MarketplaceMasthead } from '@/components/marketplace/MarketplaceMasthead';
import {
  useGroupPhotos,
  useMarketplaceSubcategoryGroupCounts,
} from '@/hooks/useMarketplaceQueries';
import { useAdultAcknowledgement } from '@/hooks/useAdultContent';
import { ADULT_DEPARTMENTS, DEPARTMENT_GROUPS, DEPARTMENT_ORDER } from '@/lib/marketplaceTaxonomy';
import { useMarketplaceLabels } from '@/components/marketplace/useMarketplaceLabels';
import { groupIcon, toyGroupMeta } from '@/lib/marketplaceCategoryMeta';
import { DepartmentArt } from '@/components/marketplace/DepartmentArt';
import { PageContainer } from '@/components/layout/PageContainer';
import type { TransitIconName } from '@/components/transit/transitIconPaths';

/**
 * Every stop on the line, grouped by the line it belongs to.
 *
 * WHAT THIS PAGE USED TO RENDER, and why it must never go back:
 * it called `useMarketplaceSubcategoryTiles(null)` →
 * `get_marketplace_subcategory_counts`, which returns the RAW MERCHANT
 * `subcategory_slug` gated only by `HAVING count(*) >= 3`. Measured on prod:
 * 698 tiles (1,063 with 18+ on), of which 118 were merchant breadcrumb paths
 * (`pride_>_jersey_>_crop_jersey_shirts`), 195 carried URL-hostile punctuation,
 * and one was a filter facet string (`good_for_beginners,discreet,under_$50`,
 * 182 listings). `subcategory_slug` is a GENERATED column that replaces only
 * whitespace and hyphens, so `>`, `,`, `$`, `&` and `/` survived into the href
 * AND into `<link rel=canonical>`. Worse, every one of those 698 landed on
 * `MarketplaceCategory`'s legacy branch, which has no refinement UI at all.
 *
 * It now reads `subcategory_group` — the v3 classifier's canonical vocabulary,
 * 100% populated on every active listing — which is the same grain
 * `MarketplaceLineIndex` has always used for its department tiles.
 *
 * SECTIONED, NOT FLAT-RANKED, and that is load-bearing rather than taste. Six
 * group slugs collide with department slugs (apparel, underwear, swimwear,
 * jewelry, services, other). A flat grid would print a tile "Underwear 4,278"
 * one click from a hub tile "Underwear 6,202"; under a department heading that
 * also says Underwear, the two numbers read as hierarchy instead of as a bug.
 * The "All <department>" link in each heading row is what names the larger of
 * the two.
 *
 * LINKS GO TO `/marketplace/category/<department>?g=<group>`, never to
 * `/marketplace/category/<group>`: for those same six slugs the latter renders
 * the DEPARTMENT page, whose count disagrees with the tile the reader clicked.
 * `MarketplaceCategory` already reads `?g=`, so this needs no new route.
 *
 * The raw-slug routes still work and are deliberately untouched — inbound links
 * depend on them (see `marketplaceFilterParams.ts`). This page just stops
 * manufacturing them.
 */
export default function MarketplaceCategories() {
  const taxonomyRevision = useMarketplaceTaxonomy();
  const { t } = useTranslation();
  const labels = useMarketplaceLabels();

  // Same source as the hub, so a group's number here matches the grid it opens
  // and the department tile it sits under. Hardcoding SFW would make this page
  // disagree with the hub for every reader who has opted in.
  const { acknowledged } = useAdultAcknowledgement();
  const { data: groups, loading } = useMarketplaceSubcategoryGroupCounts(null, acknowledged);

  const { sections, singles, orphans, stopCount } = useMemo(() => {
    // Imported vocabulary bindings change with this external-store revision.
    void taxonomyRevision;

    const counts = new Map(groups.map((g) => [g.slug, g.count]));

    const built = DEPARTMENT_ORDER.filter((d) => d !== 'other')
      .filter((d) => acknowledged || !ADULT_DEPARTMENTS.has(d))
      .map((d) => ({
        slug: d,
        stops: (DEPARTMENT_GROUPS[d] ?? [])
          .filter((g) => (counts.get(g) ?? 0) > 0)
          .map((g) => ({ slug: g, count: counts.get(g) ?? 0 })),
      }))
      .filter((s) => s.stops.length > 0);

    // A group the SQL classifier returns that this client cannot route to a
    // department. Zero today, but the mirror in marketplaceTaxonomy.ts is kept
    // in sync with the SQL by hand, and `apparel` sat orphaned in exactly this
    // way — 782 listings that a naive iteration over DEPARTMENT_GROUPS dropped
    // without a trace. Surfacing beats silently losing a whole group; these
    // link through the browse filter, which needs no department.
    const routed = new Set(Object.values(DEPARTMENT_GROUPS).flat());
    const stray = groups
      .filter((g) => !routed.has(g.slug) && g.count > 0)
      .sort((a, b) => b.count - a.count);

    // A department with ONE category was a whole band: a heading, one lone
    // tile and an "All x →" link to the same listings. Five of eight
    // departments are that shape, so the page was mostly empty bands. They
    // share one band instead, each tile naming its department. Only when there
    // are at least two: a shared band of one is the same lone tile again.
    const singles = built.filter((sec) => sec.stops.length === 1);
    const pooled = singles.length >= 2;

    return {
      sections: pooled ? built.filter((sec) => sec.stops.length > 1) : built,
      singles: pooled ? singles : [],
      orphans: stray,
      stopCount: built.reduce((n, s) => n + s.stops.length, 0) + stray.length,
    };
  }, [groups, acknowledged, taxonomyRevision]);

  const photoPairs = useMemo(
    () =>
      [...sections, ...singles].flatMap((sec) =>
        sec.stops.map((stop) => ({ department: sec.slug, group: stop.slug })),
      ),
    [sections, singles],
  );
  const { data: groupPhotos } = useGroupPhotos(photoPairs);

  useMeta({
    title: 'All categories — Marketplace',
    description: 'Browse every queer-friendly marketplace category on Queer Guide.',
    canonicalPath: '/marketplace/categories',
  });

  return (
    <div className="min-h-screen">
      <MarketplaceMasthead
        size="page"
        backTo={{ label: t('breadcrumb.marketplace', 'Marketplace'), to: '/marketplace' }}
        eyebrow={t('marketplace.categories.eyebrow', 'Marketplace · Every stop')}
        title={t('marketplace.categories.title', 'All categories.')}
        // No longer "ranked by active listings" — the order is the canonical
        // one the department pages use, so the two agree.
        lede={t(
          'marketplace.categories.lede',
          'Every queer-friendly marketplace category, grouped by department.',
        )}
        count={
          loading
            ? t('common.counting', 'Counting…')
            : t('marketplace.categories.count', {
                count: stopCount,
                departments: sections.length + singles.length,
                defaultValue: '{{count}} categories in {{departments}} departments',
              })
        }
      />

      <PageContainer>
        {loading ? (
          <ul
            ref={packPhotoGrid}
            className="m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-3 lg:grid-cols-5"
          >
            {Array.from({ length: 10 }).map((_, i) => (
              <li key={i} aria-hidden="true" className="overflow-hidden rounded-container bg-card">
                <div className="aspect-[16/10] animate-pulse bg-muted" />
                <div className="flex flex-col gap-2 p-4">
                  <div className="h-4 w-2/3 animate-pulse bg-muted" />
                  <div className="h-3 w-1/2 animate-pulse bg-muted" />
                </div>
              </li>
            ))}
          </ul>
        ) : sections.length === 0 && singles.length === 0 && orphans.length === 0 ? (
          <p className="text-muted-foreground">
            {t('marketplace.categories.none', 'No categories yet.')}{' '}
            <LocalizedLink to="/marketplace" className="underline underline-offset-4">
              {t('marketplace.browseAll', 'Browse the marketplace')}
            </LocalizedLink>
          </p>
        ) : (
          <>
            {sections.map((section) => (
              <section
                key={section.slug}
                aria-labelledby={`dept-${section.slug}`}
                className="mb-12"
              >
                <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  {/* text-headline, not the hub's text-display: this heading
                      repeats up to ten times under a hero masthead, and the
                      rank ladder wants a step down from the page title. */}
                  <h2 id={`dept-${section.slug}`} className="font-display text-headline">
                    {labels.department(section.slug)}
                  </h2>
                  <LocalizedLink
                    to={`/marketplace/category/${section.slug}`}
                    className="text-15 font-bold no-underline hover:underline"
                  >
                    {t('marketplace.categories.allOf', 'All {{name}}', {
                      name: labels.inline(labels.department(section.slug)),
                    })}{' '}
                    <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
                      →
                    </span>
                  </LocalizedLink>
                </div>

                <ul
                  ref={packPhotoGrid}
                  className="m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-3 lg:grid-cols-5"
                >
                  {section.stops.map((stop, i) => {
                    const meta = toyGroupMeta(stop.slug);
                    return (
                      <li key={stop.slug}>
                        <CategoryPlateTile
                          to={`/marketplace/category/${section.slug}?g=${stop.slug}`}
                          plateSlug={section.slug}
                          glyph={groupIcon(stop.slug, section.slug)}
                          index={i}
                          count={section.stops.length}
                          label={labels.group(stop.slug)}
                          photos={groupPhotos[`${section.slug}/${stop.slug}`]}
                          blurb={meta?.blurb}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {singles.length > 0 && (
              <section aria-labelledby="dept-pooled" className="mb-12">
                <div className="mb-6">
                  <h2 id="dept-pooled" className="font-display text-headline">
                    {t('marketplace.categories.moreDepartments', 'More departments')}
                  </h2>
                </div>
                <ul
                  ref={packPhotoGrid}
                  className="m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-3 lg:grid-cols-5"
                >
                  {singles.map((section) => {
                    const stop = section.stops[0];
                    return (
                      <li key={section.slug}>
                        {/* Still links through ?g=, so the count on the tile is
                            the count on the page it opens (see the collision
                            test). The department rides as the tile's context
                            line, since it no longer has a heading of its own. */}
                        <CategoryPlateTile
                          to={`/marketplace/category/${section.slug}?g=${stop.slug}`}
                          plateSlug={section.slug}
                          glyph={groupIcon(stop.slug, section.slug)}
                          index={0}
                          count={1}
                          label={labels.group(stop.slug)}
                          context={labels.department(section.slug)}
                          photos={groupPhotos[`${section.slug}/${stop.slug}`]}
                          blurb={toyGroupMeta(stop.slug)?.blurb}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {orphans.length > 0 && (
              <section aria-labelledby="dept-more" className="mb-12">
                <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 id="dept-more" className="font-display text-headline">
                    {t('common.more', 'More')}
                  </h2>
                </div>
                <ul
                  ref={packPhotoGrid}
                  className="m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-3 lg:grid-cols-5"
                >
                  {orphans.map((stop, i) => (
                    <li key={stop.slug}>
                      <CategoryPlateTile
                        to={`/marketplace?grp=${stop.slug}`}
                        plateSlug="other"
                        glyph={groupIcon(stop.slug, null)}
                        index={i}
                        count={orphans.length}
                        label={labels.group(stop.slug)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </PageContainer>
    </div>
  );
}

/**
 * A group tile drawn the way the hub draws a department tile: a plate with the
 * group's mark in a station disc on the yellow line, then a numbered title and
 * the listing count. Same component as the hub (`DepartmentArt`) rather than a
 * look-alike, so the two pages cannot drift apart. `index`/`count` are the
 * position within THIS department's section, so each section reads as one
 * continuous line.
 */
function CategoryPlateTile({
  to,
  plateSlug,
  glyph,
  index,
  count,
  label,
  photos,
  blurb,
  context,
}: {
  to: string;
  plateSlug: string;
  glyph: TransitIconName;
  index: number;
  count: number;
  label: string;
  photos?: string[];
  blurb?: string;
  /** Replaces the ordinal: the department a pooled tile belongs to. */
  context?: string;
}) {
  return (
    <LocalizedLink
      to={to}
      className="group flex h-full flex-col overflow-hidden rounded-container border border-border-hairline bg-card no-underline card-lift-sm"
    >
      {(photos?.length ?? 0) >= 3 ? (
        <div
          aria-hidden="true"
          onLoadCapture={fitPhotoStrip}
          className="flex items-start gap-0.5 overflow-hidden"
        >
          {photos!.map((src) => (
            <img
              key={src}
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="min-w-0 flex-1 h-auto object-contain"
            />
          ))}
        </div>
      ) : (
        <DepartmentArt
          slug={plateSlug}
          glyph={glyph}
          index={index}
          count={count}
          className="border-b border-border-hairline"
        />
      )}
      <div className="flex flex-1 flex-col gap-1 p-4">
        {context && context !== label && (
          <span className="text-2xs uppercase tracking-label text-muted-foreground">{context}</span>
        )}
        <span className="flex items-baseline gap-2">
          {!context && (
            <span className="text-2xs tabular-nums text-muted-foreground">
              {String(index + 1).padStart(2, '0')}
            </span>
          )}
          <span className="text-title font-bold leading-tight text-balance">{label}</span>
        </span>
        {blurb && (
          <span className="text-13 leading-snug text-muted-foreground text-pretty">{blurb}</span>
        )}
      </div>
    </LocalizedLink>
  );
}
