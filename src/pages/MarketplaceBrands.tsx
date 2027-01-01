import { packPhotoGrid } from '@/components/ui/photoGrid';
import { LayoutGrid, List } from '@/components/icons';
import { useAdultAcknowledgement } from '@/hooks/useAdultContent';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeta } from '@/hooks/useMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { PageContainer } from '@/components/layout/PageContainer';
import { MarketplaceMasthead } from '@/components/marketplace/MarketplaceMasthead';
import { BrandPlate } from '@/components/marketplace/BrandPlate';
import { BrandGalleryTile } from '@/components/marketplace/BrandGalleryTile';
import { BrandIndexRow } from '@/components/marketplace/BrandIndexRow';
import { BrandMarkTile } from '@/components/marketplace/BrandMarkTile';
import { useMarketplaceLabels } from '@/components/marketplace/useMarketplaceLabels';
import { COMMUNITY_OWNED_OPTIONS } from '@/components/marketplace/marketplaceFilterOptions';
import {
  useMarketplaceBrandsDirectory,
  useMarketplaceBrandCovers,
  useAdultMakerPhotos,
  type DirectoryBrand,
} from '@/hooks/useMarketplaceBrands';
import { FilterChip } from '@/components/transit/FilterChip';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { StickyLetterBar } from '@/components/ui/StickyLetterBar';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { CoverageNote } from '@/components/intent/CoverageNote';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';

/** How many makers the highlight band asks for. The RPC clamps at 24. */
const FEATURED_COUNT = 12;

/**
 * Makers rendered before "Show more". Client-side — no network.
 *
 * The gallery's step is deliberately far smaller than the index's. A ruled row
 * is ~56px and scans in ONE dimension, so 120 of them is a column a reader
 * flicks down; a tile is ~300px and scans in TWO, so 120 tiles is roughly eight
 * screens of photographs — which is the "too long, overwhelming" this rebuild
 * exists to fix, merely restated in pictures.
 */
const GALLERY_STEP = 48;
const INDEX_STEP = 120;

/**
 * The letter bucket a maker files under.
 *
 * Diacritics are folded first, so "Éclat" indexes at E where a naive
 * `charAt(0)` would drop it into the "#" bucket alongside the brands whose
 * names genuinely begin with a digit or a symbol. Measured on prod after
 * `99100101143000`, that is exactly one: "1979 SAS (Teil der Marc Dorcel
 * Group)", a real company. An EMPTY "#" bucket would mean the feed-ID
 * retirement rule had over-reached and taken it too.
 */
function initialOf(name: string): string {
  const first = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .charAt(0)
    .toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

/**
 * Sort key for a bucket: "#" files at the END of the index, never the start.
 *
 * `localeCompare` alone puts digits and symbols before "A", so the A–Z view
 * OPENED on the "#" bucket — and at the time that bucket was 15 brands of
 * which 13 were merchant-feed ID artifacts ("12807-203758186"), carrying 143
 * listings between them. The count ordering had buried them; switching to A–Z
 * promoted the worst names in the catalogue to the first thing a reader sees.
 *
 * Filing them last is also just what a printed index does — numbers and
 * symbols are the tail, whatever the data underneath is doing.
 *
 * The data half is now fixed at the source, so this rule is no longer
 * carrying it: `99100101143000` retired the 20 feed-ID rows corpus-wide and
 * re-keyed their 190 listings onto the merchant's real brand, and
 * `marketplace_register_brands()` refuses to mint another. The "#" bucket is
 * one legitimate brand, not fifteen.
 *
 * Do NOT read this ordering as a suppression mechanism, and do NOT add a
 * display filter on top of it — a filter hides rows here while leaving them
 * in search and on their own /marketplace/brands/:slug pages, which is the
 * half-fix the migration exists to avoid.
 */
function bucketRank(name: string): number {
  return initialOf(name) === '#' ? 1 : 0;
}

/**
 * The makers directory — /marketplace/brands.
 *
 * Four bands: the controls, a rotating highlight, the catalogue, and the ink
 * block. The catalogue's FORM is the part worth understanding.
 *
 * ── The highlight rotates, so it may not call itself a ranking ──────────────
 *
 * The band used to be the top twelve by `product_count` and was titled "Most
 * listings", which was exactly true. It now rotates daily over the 94 makers
 * that clear the band's gates, so that title would be a claim the page no
 * longer earns — the same defect as a comment that outlives its data, one
 * layer up. It says what it now is: a dozen makers, different each day, and
 * explicitly not a ranking.
 *
 * Rotation is the SERVER'S (the RPC seeds on its own date). Nothing here
 * animates, auto-advances or carousels: "rotating" is a different set on a
 * different day, not motion. A carousel would also put the makers it is
 * showing behind a timer the reader did not ask for.
 *
 * ── The catalogue is a GALLERY or an INDEX, and the toggle picks which ──────
 *
 * 871 makers is too many to meet as one undifferentiated run, in any form.
 * Both halves of that were measured before choosing:
 *
 *   • A gallery over everything does not work. 214 of 871 makers have no
 *     product photograph at all, so a tile each means 214 boxes with a hole in
 *     them — and 871 tiles is a bigger wall than 871 rows, not a smaller one.
 *   • An index over everything is what this page did, and it is right for
 *     LOOKING SOMETHING UP and wrong for BROWSING. 657 makers have a
 *     photograph and the page was showing none of them.
 *
 * So the view toggle chooses the form, and each form does the job it is good
 * at. Gallery: the makers with photography, biggest first, 48 at a time.
 * A–Z index: every maker as a ruled row under letter headings, which is the
 * shape a catalogue index has had for as long as catalogues have existed.
 *
 * In gallery view the coverless makers are NOT dropped — they follow in their
 * own section. And that section is named for what they ARE, which is not what
 * it first claimed. The cover is drawn only from `sfw`/`suggestive` listings,
 * because this page is ungated; measured on prod (2026-10-31), every one of the
 * 259 coverless makers has adult/explicit listings and 253 list nothing else.
 * "Makers we have no photograph of" was false — we hold the photographs and
 * keep them off this page on purpose — and it described our pipeline rather
 * than the makers, which is why nobody could make sense of it. The RPC now
 * says so directly (`adult_only`, `99991793435077`), and the page never infers
 * it from a missing cover: the 6 coverless makers that ALSO sell sfw goods go
 * to a neutral "More makers" section instead. Both render as compact mark
 * tiles (`BrandMarkTile`) — the gallery's card language without an empty
 * photo well.
 *
 * ── Contracts that are not styling ─────────────────────────────────────────
 *
 * The highlight band is the head of the CATALOGUE, not of the RESULTS, so it
 * unmounts the moment the reader searches or filters — left up, it puts twelve
 * unrelated makers above a search for something else and reads as the answer.
 * Its makers then rejoin the catalogue below, or the very search meant to find
 * them could not.
 *
 * Ownership chips are a widening OR, and the CoverageNote renders whenever one
 * is active. That is a content-safety contract, not decoration: filtering to
 * "Queer-owned" produces a page that looks like an exhaustive list of the
 * queer-owned brands we carry, and it is nothing of the kind — 37 of 871
 * brands carry any ownership tag at all.
 *
 * Filtering runs in memory over the whole catalogue (one request) rather than
 * against PostgREST. See `useMarketplaceBrandsDirectory` for why.
 */
export default function MarketplaceBrands() {
  const { t } = useTranslation();
  const labels = useMarketplaceLabels();
  const [search, setSearch] = useState('');
  const [ownership, setOwnership] = useState<string[]>([]);
  const [view, setView] = useState<'gallery' | 'az'>('gallery');
  const [letter, setLetter] = useState<string | null>(null);
  const [shown, setShown] = useState(GALLERY_STEP);

  const { data: all, isLoading } = useMarketplaceBrandsDirectory();
  const { data: featured } = useMarketplaceBrandCovers(FEATURED_COUNT);
  const brands = useMemo(() => all ?? [], [all]);
  const featuredBrands = useMemo(() => featured ?? [], [featured]);

  useMeta({
    title: 'Makers — Marketplace',
    description: 'Brands and makers listed on the Queer Guide marketplace.',
    canonicalPath: '/marketplace/brands',
  });

  useBreadcrumbs([
    { label: t('breadcrumb.marketplace', 'Marketplace'), href: '/marketplace' },
    { label: t('marketplace.makers', 'Makers') },
  ]);

  const isFiltering = search.trim() !== '' || ownership.length > 0;
  const showHighlight = !isFiltering && featuredBrands.length > 0;

  const availableLetters = useMemo(
    () => new Set(brands.map((b) => initialOf(b.display_name))),
    [brands],
  );
  const floor = useMemo(() => {
    const needle = search.trim().toLowerCase();
    // Only skip the highlighted makers when they are actually on screen above.
    const skip = showHighlight ? new Set(featuredBrands.map((b) => b.slug)) : new Set<string>();

    const rows = brands.filter((b) => {
      if (skip.has(b.slug)) return false;
      if (needle && !b.display_name.toLowerCase().includes(needle)) return false;
      if (ownership.length > 0 && !(b.ownership_tags ?? []).some((tg) => ownership.includes(tg))) {
        return false;
      }
      // A letter bucket only means anything against an alphabetical ordering.
      if (view === 'az' && letter && initialOf(b.display_name) !== letter) return false;
      return true;
    });

    // `brands` already arrives ordered by product_count, so only A–Z re-sorts.
    // localeCompare so "Ålesund" files next to "Alexander", not after "Zebra";
    // bucketRank first so the "#" tail cannot sort ahead of "A".
    return view === 'az'
      ? [...rows].sort(
          (a, b) =>
            bucketRank(a.display_name) - bucketRank(b.display_name) ||
            a.display_name.localeCompare(b.display_name),
        )
      : rows;
  }, [brands, featuredBrands, showHighlight, search, ownership, view, letter]);

  /**
   * The gallery/index split, computed ONCE over the filtered catalogue.
   *
   * Partitioning before the slice is what makes the two sections coherent: a
   * split computed over the visible window would move makers between the
   * gallery and the index as the reader pressed "Show more", which is the sort
   * of thing that reads as the page losing its place.
   */
  const [withCover, adultOnly] = useMemo(() => {
    if (view === 'az') return [[], [], []] as DirectoryBrand[][];
    const cover: DirectoryBrand[] = [];
    const adult: DirectoryBrand[] = [];
    const rest: DirectoryBrand[] = [];
    for (const b of floor) {
      // `adult_only` comes from the RPC; it is never inferred from the
      // missing cover. `=== true` so an older function without the column
      // lands makers in the neutral section rather than labelling them adult.
      if (b.cover_url) cover.push(b);
      else if (b.adult_only === true) adult.push(b);
      else rest.push(b);
    }
    return [cover, adult, rest];
  }, [floor, view]);

  const { acknowledged } = useAdultAcknowledgement();
  const { data: adultPhotos } = useAdultMakerPhotos(
    adultOnly.map((b) => b.display_name),
    acknowledged,
  );
  const adultTiles = useMemo(
    () =>
      adultPhotos
        ? adultOnly.map((b) =>
            adultPhotos[b.display_name] ? { ...b, cover_url: adultPhotos[b.display_name] } : b,
          )
        : adultOnly,
    [adultOnly, adultPhotos],
  );

  const step = view === 'az' ? INDEX_STEP : GALLERY_STEP;
  const visibleTiles = view === 'az' ? [] : withCover.slice(0, shown);
  /**
   * The two sections page INDEPENDENTLY, and that is a correctness fix rather
   * than a preference.
   *
   * The first cut gave them one shared budget, so the index only began once
   * the gallery was exhausted: `max(0, shown - withCover.length)`. With 657
   * makers carrying a photograph and a step of 48, that put the 214 without
   * one behind FOURTEEN presses of "Show more" — reachable in principle and
   * unreachable in practice. That is the same failure as dropping them from
   * the query, arrived at through pagination instead of through a filter, and
   * it is invisible from the page: the gallery looks complete either way.
   *
   * The cost is a second button. That is the honest trade — one button that
   * silently grows whichever list the reader is not looking at is worse.
   */
  const visibleRows = view === 'az' ? floor.slice(0, shown) : [];

  /** Reset both slices on any control change — never in an effect. */
  const withReset =
    <T,>(fn: (value: T) => void) =>
    (value: T) => {
      setShown(step);
      fn(value);
    };

  const toggleOwnership = withReset((value: string) =>
    setOwnership((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value],
    ),
  );

  const setViewMode = (next: 'gallery' | 'az') => {
    setShown(next === 'az' ? INDEX_STEP : GALLERY_STEP);
    setView(next);
    // A letter filter that survives into the gallery is invisible: the bar
    // that set it is gone and the makers it removed never come back.
    if (next === 'gallery') setLetter(null);
  };

  const total = isFiltering ? floor.length : brands.length;

  return (
    <div className="min-h-screen">
      <MarketplaceMasthead
        eyebrow={t('marketplace.makersEyebrow', 'Marketplace · Makers')}
        title={t('marketplace.makersTitle', 'Makers.')}
        lede={t('marketplace.makersLede', 'Every brand with something listed on the marketplace.')}
        count={
          isLoading && brands.length === 0
            ? t('common.counting', 'Counting…')
            : t('marketplace.brandsInView', {
                defaultValue: '{{count}} brands in view',
                count: total,
              })
        }
      />

      {/* ── 1. Controls ──────────────────────────────────────────────────── */}
      {/* ABOVE the highlight, not below it. Below, the search box sat under
          twelve large tiles — about two screens down at 1440px and past
          2,000px on a phone — so the reader looking for ONE maker had to
          scroll the whole highlight first. The highlight already unmounts the
          moment they type, so nothing it offers is lost by coming second. */}
      <section className="border-b border-border-hairline">
        <PageContainer flush className="flex flex-col gap-4 py-4 md:py-6">
          <label className="flex h-12 items-center gap-2 bg-card px-4 shadow-soft rounded-container">
            <TransitIcon name="search" size={24} />
            <span className="sr-only">{t('marketplace.searchMakers', 'Search makers')}</span>
            <input
              value={search}
              onChange={(e) => {
                setShown(step);
                setSearch(e.target.value);
              }}
              placeholder={t('marketplace.searchMakers', 'Search makers')}
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none md:text-15"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {COMMUNITY_OWNED_OPTIONS.map((o) => (
              <FilterChip
                key={o.value}
                active={ownership.includes(o.value)}
                label={
                  <>
                    <o.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {labels.ownership(o.value)}
                  </>
                }
                onClick={() => toggleOwnership(o.value)}
              />
            ))}

            <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-border" />

            {/* Labelled "View" rather than "Sort": these do not reorder one
                list, they choose between two different presentations of the
                catalogue, and calling that a sort would mislead. */}
            <div role="group" aria-label={t('marketplace.viewMakers', 'View makers')}>
              <span className="sr-only">{t('marketplace.viewMakers', 'View makers')}</span>
              <span className="flex gap-2">
                <FilterChip
                  active={view === 'gallery'}
                  label={
                    <>
                      <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {t('marketplace.viewGallery', 'Gallery')}
                    </>
                  }
                  onClick={() => setViewMode('gallery')}
                />
                <FilterChip
                  active={view === 'az'}
                  label={
                    <>
                      <List className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {t('marketplace.viewAz', 'A–Z index')}
                    </>
                  }
                  onClick={() => setViewMode('az')}
                />
              </span>
            </div>
          </div>
        </PageContainer>
      </section>

      {/* ── 2. The highlight ─────────────────────────────────────────────── */}
      {showHighlight && (
        <section
          aria-labelledby="makers-counter"
          className="overflow-hidden rounded-container border-b border-border-hairline bg-surface-container-low"
        >
          <PageContainer flush className="py-8 md:py-12">
            <SectionHeader
              id="makers-counter"
              eyebrow={t('marketplace.makersCounterEyebrow', 'The counter')}
              // NOT "Most listings" and never "Featured" or "Picks": the band
              // rotates over everyone who qualifies, so a ranking word would
              // be false and a curation word would claim an editorial judgement
              // nobody made.
              title={t('marketplace.makersCounterTitle', 'On the counter today')}
              subtitle={t(
                'marketplace.makersCounterSubtitle',
                'A different set of makers each day, drawn from everyone with photographed goods on the shelf. Not a ranking.',
              )}
            />
            <ul
              ref={packPhotoGrid}
              className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
            >
              {featuredBrands.map((b) => (
                <li key={b.slug}>
                  <BrandPlate brand={b} />
                </li>
              ))}
            </ul>
          </PageContainer>
        </section>
      )}

      {/* ── 3. The catalogue ─────────────────────────────────────────────── */}
      <PageContainer>
        {ownership.length > 0 && (
          <CoverageNote>
            {t(
              'marketplace.ownershipNote',
              'Ownership is recorded for a small share of the brands we list. Most have no ownership information, and we do not claim any for them. This filter shows only the brands where someone checked.',
            )}
          </CoverageNote>
        )}

        {/* The bar filters rather than jumps, so it is only coherent while the
            rows beneath it are in alphabetical order. */}
        {view === 'az' && (
          <StickyLetterBar
            letter={letter}
            available={availableLetters}
            onChange={(next) => {
              setShown(INDEX_STEP);
              setLetter(next);
            }}
          />
        )}

        {isLoading && brands.length === 0 ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse bg-muted rounded-element" />
            ))}
          </div>
        ) : floor.length === 0 ? (
          <p className="text-muted-foreground">
            {t('marketplace.noMakers', 'No makers match that.')}{' '}
            <LocalizedLink to="/marketplace" className="underline underline-offset-4">
              {t('marketplace.browseAll', 'Browse the marketplace')}
            </LocalizedLink>
          </p>
        ) : (
          <>
            {showHighlight && (
              <SectionHeader
                id="makers-floor"
                title={t('marketplace.makersFloorTitle', 'Every other maker')}
              />
            )}

            {visibleTiles.length > 0 && (
              <ul
                ref={packPhotoGrid}
                className="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6"
              >
                {visibleTiles.map((b) => (
                  <li key={b.slug}>
                    <BrandGalleryTile brand={b} />
                  </li>
                ))}
              </ul>
            )}

            {/* The gallery's own control. It must sit ABOVE the index section
                rather than at the foot of the page: a single button below both
                lists cannot say which one it grows. */}
            {withCover.length > visibleTiles.length && (
              <div className="mt-10 flex items-center justify-center">
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => setShown((n) => n + GALLERY_STEP)}
                >
                  {t('marketplace.showMoreWithPhotos', {
                    defaultValue: 'Show {{count}} more with photos',
                    count: Math.min(GALLERY_STEP, withCover.length - visibleTiles.length),
                  })}
                </Button>
              </div>
            )}

            {/* Named for what these makers ARE. Their goods are adult-rated, so
                their photographs stay off this ungated page — not "we have no
                photograph", which was false and read as a data gap. */}
            <MarkTileSection
              // Remounting on any control change resets its page — no effect.
              key={`adult|${search}|${ownership.join()}`}
              id="makers-adult"
              brands={adultTiles}
              spaced={withCover.length > 0}
              title={t('marketplace.makersAdultTitle', 'Adult makers')}
              subtitle={t('marketplace.makersAdultSubtitle', {
                defaultValue:
                  '{{count}} makers whose range is adult-rated. We keep their product photos off this page — open a maker to see what they make.',
                count: adultOnly.length,
              })}
              moreLabel={(count) =>
                t('marketplace.showMoreAdultMakers', {
                  defaultValue: 'Show {{count}} more adult makers',
                  count,
                })
              }
            />

            {/* Two columns from lg. One ruled row across a 1600px container put
                a maker's name ~1,250px from its own listing count, and 120
                rows at ~57px made this list most of the page's height. CSS
                columns keep the DOM (and so the reading order) a single list;
                `break-inside-avoid` keeps a letter heading with its first row. */}
            {visibleRows.length > 0 && (
              <ul className="m-0 list-none p-0 lg:columns-2 lg:gap-x-12">
                {visibleRows.map((b, i) => {
                  const bucket = initialOf(b.display_name);
                  const showHeading =
                    i === 0 || bucket !== initialOf(visibleRows[i - 1].display_name);
                  return (
                    <li key={b.slug} className="break-inside-avoid">
                      {showHeading && (
                        <h3
                          className="mb-2 mt-8 flex items-center gap-4 font-display text-headline leading-none after:h-px after:flex-1 after:bg-border-hairline first:mt-0"
                          aria-label={
                            bucket === '#'
                              ? t(
                                  'marketplace.makersNonAlpha',
                                  'Makers filed under numbers and symbols',
                                )
                              : undefined
                          }
                        >
                          {bucket}
                        </h3>
                      )}
                      <BrandIndexRow brand={b} />
                    </li>
                  );
                })}
              </ul>
            )}

            {view === 'az' && floor.length > visibleRows.length && (
              <div className="mt-10 flex items-center justify-center">
                <Button variant="outline" size="lg" onClick={() => setShown((n) => n + INDEX_STEP)}>
                  {t('marketplace.showMoreMakers', {
                    defaultValue: 'Show {{count}} more',
                    count: Math.min(INDEX_STEP, floor.length - visibleRows.length),
                  })}
                </Button>
              </div>
            )}
          </>
        )}
      </PageContainer>
    </div>
  );
}

/**
 * A section of compact mark tiles with its own "Show more". Pages
 * independently of the gallery above it — a shared budget once put these
 * makers fourteen presses away (see `visibleRows`). Renders nothing when empty.
 */
function MarkTileSection({
  id,
  brands,
  spaced,
  eyebrow,
  title,
  subtitle,
  moreLabel,
}: {
  id: string;
  brands: DirectoryBrand[];
  spaced: boolean;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  moreLabel: (count: number) => string;
}) {
  const [shown, setShown] = useState(GALLERY_STEP);
  if (brands.length === 0) return null;
  const visible = brands.slice(0, shown);
  return (
    <section aria-labelledby={id} className={spaced ? 'mt-16' : undefined}>
      <SectionHeader id={id} eyebrow={eyebrow} title={title} subtitle={subtitle} />
      {visible.some((b) => b.cover_url) ? (
        <ul
          ref={packPhotoGrid}
          className="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6"
        >
          {visible.map((b) => (
            <li key={b.slug}>
              {b.cover_url ? <BrandGalleryTile brand={b} /> : <BrandMarkTile brand={b} />}
            </li>
          ))}
        </ul>
      ) : (
        <ul
          ref={packPhotoGrid}
          className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
        >
          {visible.map((b) => (
            <li key={b.slug}>
              <BrandMarkTile brand={b} />
            </li>
          ))}
        </ul>
      )}
      {brands.length > visible.length && (
        <div className="mt-10 flex items-center justify-center">
          <Button variant="outline" size="lg" onClick={() => setShown((n) => n + GALLERY_STEP)}>
            {moreLabel(Math.min(GALLERY_STEP, brands.length - visible.length))}
          </Button>
        </div>
      )}
    </section>
  );
}
