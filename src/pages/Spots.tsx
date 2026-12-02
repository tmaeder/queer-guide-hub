import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Map as MapIcon, Search } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { PageContainer } from '@/components/layout/PageContainer';
import { Card } from '@/components/ui/card';
import { Image } from '@/components/ui/Image';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { useMeta } from '@/hooks/useMeta';
import { useDebounce } from '@/hooks/useDebounce';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { useSpotsList, SPOTS_PAGE_SIZE, type SpotListItem } from '@/hooks/useSpotsList';
import { contentTypeGlyph, orgGlyph } from '@/lib/cardGlyphs';
import { spotPath, type SpotKind } from '@/lib/spotsUrl';

const CHIPS: Array<{ id: 'all' | SpotKind; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'place', label: 'Places' },
  { id: 'organization', label: 'Organizations' },
];

const GRID = 'grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

function SpotCard({ spot }: { spot: SpotListItem }) {
  const isOrg = spot.kind === 'organization';
  const eyebrow = isOrg ? 'Organization' : (spot.category ?? 'Place');
  const glyph = isOrg ? orgGlyph(spot.roles) : contentTypeGlyph('venue', spot.category);
  const path = spotPath(spot.kind, spot.slug);
  return (
    <CardHoverEffect>
      <Card hoverable="group" className="h-full overflow-hidden">
        <Image
          src={spot.image_url}
          fit={isOrg ? 'contain' : 'cover'}
          plate={isOrg ? 'paper' : undefined}
          alt=""
          aspect="card"
          imageRole="cover"
          fallbackEntityType="default"
          fallbackKey={spot.id}
          fallbackGlyph={glyph}
        />
        <div className="flex flex-col gap-2 p-4">
          <p className="truncate text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            {eyebrow}
          </p>
          <h3 className="truncate text-title font-bold leading-tight">{spot.name}</h3>
          {spot.city && <p className="truncate text-13 text-muted-foreground">{spot.city}</p>}
        </div>
      </Card>
      {/* Overlay link as a sibling of the card, never a wrapper (nested-interactive). */}
      <LocalizedLink
        to={path}
        aria-label={spot.name}
        className="absolute inset-0 rounded-container no-underline"
      />
    </CardHoverEffect>
  );
}

/**
 * /spots — one directory over places (venues) and organisations. The map stays on /venues
 * (places only): organisations have no door to pin.
 */
export default function Spots() {
  const [params, setParams] = useSearchParams();
  const kindParam = params.get('kind');
  const kind: SpotKind | null =
    kindParam === 'place' || kindParam === 'organization' ? kindParam : null;
  const [query, setQuery] = useState(params.get('q') ?? '');
  const q = useDebounce(query.trim(), 300);
  // The page resets whenever the filter changes: it is stored against the filter it belongs to.
  const filterKey = `${kind}|${q}`;
  const [paging, setPaging] = useState({ key: filterKey, page: 0 });
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (next: number) => setPaging({ key: filterKey, page: next });

  useMeta({
    title: 'Spots — Queer Guide',
    description:
      'Queer places and organizations in one directory: bars, saunas, community centres, support groups, advocacy and shops.',
    canonicalPath: '/spots',
  });
  useBreadcrumbs([{ label: 'Spots' }]);

  const {
    data: spots = [],
    isPending,
    isError,
    isPlaceholderData,
    refetch,
  } = useSpotsList({ kind, q, page });
  const total = spots[0]?.total_count ?? 0;

  const setKind = (id: 'all' | SpotKind) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (id === 'all') p.delete('kind');
        else p.set('kind', id);
        return p;
      },
      { replace: true },
    );

  return (
    <PageContainer>
      <header className="mb-4">
        <h1 className="font-display text-headline leading-tight md:text-display">Spots</h1>
        <p className="mt-1 max-w-reading text-pretty text-15 text-muted-foreground">
          Places to go and organizations to turn to, in one list.
        </p>
      </header>

      <div className="mb-2 flex flex-wrap gap-2">
        <label className="flex h-11 min-w-0 basis-full items-center gap-2 bg-card px-4 shadow-soft rounded-container sm:basis-0 sm:flex-1">
          <Search size={20} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          <span className="sr-only">Search spots</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name"
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none md:text-15"
          />
        </label>
        <Button asChild variant="outline" className="h-11">
          <LocalizedLink to="/venues" className="no-underline">
            <MapIcon size={16} aria-hidden="true" />
            Map of places
          </LocalizedLink>
        </Button>
      </div>

      <div className="mb-6 flex flex-wrap gap-1" role="group" aria-label="Filter by kind">
        {CHIPS.map((chip) => {
          const active = (kind ?? 'all') === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={active}
              onClick={() => setKind(chip.id)}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-element px-3 text-13 font-semibold transition-colors ${
                active
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {isPending ? (
        <div className={GRID}>
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} variant="rectangular" height={300} className="rounded-container" />
          ))}
        </div>
      ) : isError ? (
        <div role="alert" className="flex items-center gap-4">
          <p>Could not load spots.</p>
          <Button variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : spots.length === 0 ? (
        <p className="text-muted-foreground">{q ? `No spots match “${q}”.` : 'No spots yet.'}</p>
      ) : (
        <>
          <div className={GRID}>
            {spots.map((s) => (
              <SpotCard key={s.id} spot={s} />
            ))}
          </div>
          <nav aria-label="Pages" className="mt-8 flex items-center justify-between gap-4">
            <Button
              variant="outline"
              disabled={page === 0 || isPlaceholderData}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <p className="text-13 text-muted-foreground">
              {page * SPOTS_PAGE_SIZE + 1}–{page * SPOTS_PAGE_SIZE + spots.length} of {total}
            </p>
            <Button
              variant="outline"
              disabled={isPlaceholderData || (page + 1) * SPOTS_PAGE_SIZE >= total}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </nav>
        </>
      )}
    </PageContainer>
  );
}
