import { useTranslation } from 'react-i18next';
import { fitPhotoStrip } from '@/components/ui/photoGrid';
import { useMarketplaceTaxonomy } from '@/hooks/useMarketplaceTaxonomy';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useDepartmentPhotos, useMarketplaceDepartmentCounts } from '@/hooks/useMarketplaceQueries';
import { useAdultAcknowledgement } from '@/hooks/useAdultContent';
import { ADULT_DEPARTMENTS, DEPARTMENT_ORDER } from '@/lib/marketplaceTaxonomy';
import { horizontalLine } from '@/components/transit/lineGeometry';
import { DepartmentArt } from '@/components/marketplace/DepartmentArt';
import { useMarketplaceLabels } from '@/components/marketplace/useMarketplaceLabels';
import { cn } from '@/lib/utils';
import { Image } from '@/components/ui/Image';

/**
 * The line running above the stop list.
 *
 * DELIBERATELY RINGLESS. A station ring is a claim that the line stops exactly
 * there, and the tiles below wrap into a different number of columns at every
 * breakpoint — so any ring I drew would align with a tile at one width and
 * float between two at the next. `lineGeometry`'s whole point is that a station
 * is a cubic ENDPOINT rather than something "close enough" to the path
 * (invariant 1), and faking that here would spend the one guarantee the module
 * exists to give. The tiles are the stations; this is the track they sit on.
 *
 * Stretched, so it needs both escapes: `preserveAspectRatio="none"` to fill the
 * width, and `vector-effect` so the stroke does not fatten with it.
 */
function TrackRule() {
  const line = horizontalLine(4, { view: { w: 1000, h: 40 }, mid: 20, crest: 13 });
  return (
    <svg
      viewBox={line.viewBox}
      preserveAspectRatio="none"
      className="mb-6 hidden h-10 w-full md:block"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={line.segments.join(' ')}
        fill="none"
        strokeWidth={5}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className="stroke-track-yellow"
      />
    </svg>
  );
}

/**
 * The M line's stop list: every department as a station, with live counts.
 *
 * The important property is not the shape, it is WHEN this renders. An earlier
 * version sat inside the page's `!hasActiveFilters` block, so choosing a
 * department made the entire department index vanish — the reader lost the map
 * at exactly the moment they started using it. This renders in every state and
 * marks the station you are standing at, which is what makes a filter feel like
 * a position on a line rather than a different page.
 *
 * Tile titles are Anton (`font-display`), matching the design project's
 * category hub. That is a rank-4 slot filled with a rank-3 face on purpose —
 * a station name on a transit map is set in the display face, and the section
 * heading above still outranks it by size.
 */
export function MarketplaceLineIndex({ activeDepartment }: { activeDepartment?: string }) {
  useMarketplaceTaxonomy();
  const { t } = useTranslation();
  const labels = useMarketplaceLabels();

  // Count what the visitor will actually see: gated to their 18+ state, so a tile's
  // number always matches the grid it opens. Adult-only departments stay hidden until
  // the visitor has opted in (their category pages are age-gated anyway).
  const { acknowledged } = useAdultAcknowledgement();
  const { data: departments, loading } = useMarketplaceDepartmentCounts(acknowledged);

  const counts = new Map(departments.map((d) => [d.slug, d.count]));
  const tiles = DEPARTMENT_ORDER.filter((d) => d !== 'other' && (counts.get(d) ?? 0) > 0)
    .filter((d) => acknowledged || !ADULT_DEPARTMENTS.has(d))
    .map((d) => ({ slug: d, count: counts.get(d) ?? 0 }));

  const { data: photos, loading: loadingPhotos } = useDepartmentPhotos(
    tiles.filter((t) => !ADULT_DEPARTMENTS.has(t.slug)).map((t) => t.slug),
  );

  if (!loading && tiles.length === 0) return null;

  return (
    <section aria-labelledby="category-tiles" aria-busy={loading || loadingPhotos}>
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="category-tiles" className="font-display text-display">
          {t('marketplace.departmentsHeading', 'Departments')}
        </h2>
        <LocalizedLink
          to="/marketplace/categories"
          className="text-15 font-bold no-underline hover:underline"
        >
          {t('marketplace.allCategories', 'All categories')}{' '}
          <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
            →
          </span>
        </LocalizedLink>
      </div>

      <TrackRule />

      {loading ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            // Skeleton is the plate box plus the label block, so the grid does
            // not jump height when the counts land.
            <div key={i} aria-hidden="true" className="overflow-hidden rounded-container bg-card">
              <div className="aspect-[16/10] animate-pulse rounded-container bg-muted" />
              <div className="flex flex-col gap-2 p-4">
                <div className="h-4 w-2/3 animate-pulse bg-muted" />
                <div className="h-3 w-1/2 animate-pulse bg-muted" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        // One scrolling row below md. As a two-up grid the eight tiles took
        // four rows (~1,200px at 390px) between the masthead and the search
        // bar, so a phone reader scrolled a screen and a half before they
        // could search. The row bleeds to the screen edge so a tile cut off
        // there reads as "more this way"; from md it is the grid again.
        <ul className="-mx-4 my-0 flex list-none snap-x gap-4 overflow-x-auto px-4 pb-2 no-scrollbar sm:-mx-6 sm:px-6 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:p-0 lg:grid-cols-5">
          {tiles.map((tile, i) => {
            const active = tile.slug === activeDepartment;
            return (
              <li key={tile.slug} className="w-40 shrink-0 snap-start md:w-auto">
                <LocalizedLink
                  to={`/marketplace/category/${tile.slug}`}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    // A station tile FILLS ink when it is the one you are at,
                    // and lifts when it is somewhere you could go. Never both:
                    // card-lift-sm is dropped on the active tile.
                    'group flex h-full flex-col justify-between overflow-hidden rounded-container border border-border-hairline no-underline',
                    active ? 'bg-foreground text-background' : 'bg-card card-lift-sm',
                  )}
                >
                  {/* Every tile carries a plate — that is the point of drawing
                      it rather than fetching one. The old cover query resolved
                      for six of eleven departments, so this grid mixed image
                      tiles with text-only tiles of a different height. `i` and
                      `tiles.length` window one shared line, so the plates read
                      left-to-right as a route; see `DepartmentArt`. */}
                  {(photos[tile.slug]?.length ?? 0) >= 3 ? (
                    // Three products, not one: a mosaic stands for a department.
                    <div
                      aria-hidden="true"
                      onLoadCapture={fitPhotoStrip}
                      className="image-reveal-group flex items-start gap-0.5 overflow-hidden"
                    >
                      {photos[tile.slug].map((src) => (
                        <Image
                          key={src}
                          src={src}
                          alt=""
                          aspect="card"
                          imageRole="thumb"
                          widths={[80, 160, 320]}
                          sizes="(min-width: 1024px) 10vw, 20vw"
                          rounded="none"
                          frameClassName="min-w-0 flex-1"
                          referrerPolicy="no-referrer"
                        />
                      ))}
                    </div>
                  ) : (
                    <DepartmentArt
                      slug={tile.slug}
                      index={i}
                      count={tiles.length}
                      active={active}
                      className={cn(
                        'border-b',
                        active ? 'border-background/25' : 'border-border-hairline',
                      )}
                    />
                  )}
                  <div className="flex flex-col gap-1 p-4">
                    {/* Space Grotesk 700, NOT Anton. The design project's
                        category hub sets these tiles in the display face, but
                        rank 4 is Space Grotesk here and `rankFourFace.test.ts`
                        enforces it — `text-title` may never carry a display
                        face. The repo's rank table outranks the mock. */}
                    <span className="flex items-baseline gap-2">
                      <span className="text-title font-bold leading-tight text-balance">
                        {labels.department(tile.slug)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'text-2xs uppercase tracking-label tabular-nums',
                        active ? 'text-background/80' : 'text-muted-foreground',
                      )}
                    >
                      {labels.listingCount(tile.count)}
                    </span>
                  </div>
                </LocalizedLink>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
