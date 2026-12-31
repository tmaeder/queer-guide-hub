import React from 'react';
import { useTranslation } from 'react-i18next';
import { Navigation, Tag } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { RouteBullet } from '@/components/transit/RouteBullet';
import { Highlight } from '@/components/search/Highlight';
import { searchPointId, stripHighlight } from '@/lib/searchHighlight';
import { BoostReasonBadge } from '@/components/search/BoostReasonBadge';
import { SearchFeedbackButtons } from '@/components/search/SearchFeedbackButtons';
import { QuietAddToTripButton } from '@/components/trips/QuietAddToTripButton';
import { CityNetwork } from '@/components/home/subway/CityNetwork';
import { hasCityNetwork } from '@/components/home/subway/cityNetworkAvailability';
import { formatDistance } from '@/lib/formatDistance';
import { formatNewsTag } from '@/lib/newsTags';
import { hrefForSearchResult } from '@/lib/searchRoutes';
import { resolveType } from '@/lib/searchTaxonomy';
import { eventDateAvailable, eventStateLabel } from '@/lib/eventStatus';
import { scopeLabel } from '@/lib/searchScopeLabel';
import type { SearchResult } from '@/hooks/useSearch';
import { cn } from '@/lib/utils';

const MAX_TAGS = 3;
const DATED = new Set(['event', 'festival', 'news', 'milestone']);

export interface ResultCardProps {
  result: SearchResult;
  view: 'list' | 'grid';
  query: string;
  /** Analytics only: the card navigates through its own anchor. */
  onActivate?: (result: SearchResult) => void;
  onTagClick?: (tag: string) => void;
  activeTags?: string[];
  /** The map pin for this hit is selected. */
  selected?: boolean;
}

function dateParts(iso: string | undefined, locale: string) {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return {
    day: d.toLocaleDateString(locale, { day: 'numeric' }),
    month: d.toLocaleDateString(locale, { month: 'short' }),
    full: d.toLocaleDateString(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
  };
}

function formatPrice(price: number | undefined, locale: string) {
  if (!price) return null;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(price);
}

/**
 * One search hit. The whole card is a link through an overlay SIBLING (never a
 * wrapper), so the trip/feedback buttons and tag chips are not nested inside an
 * anchor; they sit above it with `relative z-10`.
 *
 * Highlights come from Typesense; on the Postgres path the plain title and
 * description render instead.
 */
function ResultCardImpl({
  result,
  view,
  query,
  onActivate,
  onTagClick,
  activeTags,
  selected,
}: ResultCardProps) {
  const { t, i18n } = useTranslation();
  const title = result.title || '';
  if (!result.objectID || !title) return null;

  const type = resolveType(result.type) ?? result.type;
  const href = hrefForSearchResult(result, title);
  const distance = formatDistance(result._distance_m);
  const date = DATED.has(type) ? dateParts(result.date, i18n.language) : null;
  const price = formatPrice(result.price, i18n.language);
  const snippet = result._highlight?.snippet ?? result.description;
  const showNetwork = !result.imageUrl && type === 'city' && hasCityNetwork(result.slug);
  const tripEntity =
    type === 'venue' || (type === 'event' && eventDateAvailable({ status: result.eventStatus }))
      ? { type: type as 'venue' | 'event', id: result.objectID, name: title }
      : null;
  const pointId = searchPointId(result);

  const eyebrow = (
    <p className="flex min-w-0 items-center gap-1.5 text-2xs font-bold uppercase tracking-wide text-muted-foreground">
      <span className="truncate">{scopeLabel(t, type)}</span>
      {result.eventStatus && <span>· {eventStateLabel({ status: result.eventStatus }, t)}</span>}
      {result.category && (
        <>
          <span aria-hidden>·</span>
          <span className="truncate">{result.category.replace(/_/g, ' ')}</span>
        </>
      )}
    </p>
  );

  const meta = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-13 text-muted-foreground">
      {result.location && <span className="truncate">{result.location}</span>}
      {distance && (
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Navigation className="h-3 w-3" aria-hidden />
          {distance}
        </span>
      )}
      {date && <time dateTime={result.date}>{date.full}</time>}
      {price && <span className="font-bold text-foreground tabular-nums">{price}</span>}
    </div>
  );

  const active = new Set((activeTags ?? []).map((v) => v.toLowerCase()));
  const tags =
    onTagClick && result.tags?.length ? (
      <div className="relative z-10 flex flex-wrap gap-1">
        {result.tags.slice(0, MAX_TAGS).map((tag) => {
          const on = active.has(tag.toLowerCase());
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => !on && onTagClick(tag)}
              className={cn(
                'inline-flex min-h-6 items-center gap-1 rounded-badge px-1.5 text-2xs font-bold',
                on
                  ? 'bg-foreground text-background'
                  : 'bg-muted text-foreground hover:bg-foreground hover:text-background',
              )}
            >
              <Tag className="h-2.5 w-2.5" aria-hidden />
              {formatNewsTag(tag)}
            </button>
          );
        })}
      </div>
    ) : null;

  const actions = (
    <div className="relative z-10 flex items-center gap-1">
      {tripEntity && <QuietAddToTripButton variant="inline" entity={tripEntity} />}
      <SearchFeedbackButtons entity={{ type: result.type, id: result.objectID }} query={query} />
    </div>
  );

  const thumb = (size: 'sm' | 'lg') =>
    showNetwork ? (
      <CityNetwork
        slug={result.slug}
        variant="thumb"
        className={size === 'sm' ? 'p-1.5' : 'h-full p-2'}
      />
    ) : result.imageUrl ? (
      <img
        src={result.imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        {...(size === 'sm'
          ? { width: 88, height: 88 }
          : { sizes: '(max-width: 768px) 100vw, 33vw' })}
        className={
          size === 'sm'
            ? 'h-auto max-h-full w-full rounded-element object-contain'
            : 'block h-auto max-h-96 w-full object-contain'
        }
      />
    ) : date && size === 'sm' ? (
      <span className="flex flex-col items-center leading-none" aria-hidden>
        <span className="text-2xs font-bold uppercase text-muted-foreground">{date.month}</span>
        <span className="font-display text-headline">{date.day}</span>
      </span>
    ) : (
      <RouteBullet type={type} size={size === 'sm' ? 38 : 56} decorative />
    );

  const overlay = (
    <LocalizedLink
      to={href}
      aria-label={stripHighlight(title)}
      onClick={() => onActivate?.(result)}
      className="absolute inset-0 rounded-container no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  );

  const shell = cn(
    'card-lift group relative rounded-container bg-card shadow-soft',
    selected && 'ring-2 ring-foreground',
  );

  if (view === 'grid') {
    return (
      <article className={cn(shell, 'flex flex-col overflow-hidden')} data-point-id={pointId}>
        <div className="flex aspect-[16/10] items-center justify-center overflow-hidden bg-muted has-[img]:aspect-auto has-[img]:bg-transparent">
          {thumb('lg')}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-4">
          {eyebrow}
          <h3 className="line-clamp-2 text-title font-bold leading-snug">
            <Highlight text={result._highlight?.title} fallback={title} />
          </h3>
          {snippet && (
            <p className="line-clamp-2 text-sm text-muted-foreground">
              <Highlight text={snippet} />
            </p>
          )}
          {meta}
          {tags}
          <div className="mt-auto flex items-center justify-between gap-2 pt-2">
            <BoostReasonBadge reason={result._boostReason} />
            {actions}
          </div>
        </div>
        {overlay}
      </article>
    );
  }

  return (
    <article className={cn(shell, 'flex gap-4 p-4')} data-point-id={pointId}>
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-element bg-muted has-[img]:bg-transparent sm:size-22">
        {thumb('sm')}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          {eyebrow}
          <BoostReasonBadge reason={result._boostReason} />
        </div>
        <h3 className="text-title font-bold leading-snug">
          <Highlight text={result._highlight?.title} fallback={title} />
        </h3>
        {snippet && (
          <p className="line-clamp-2 text-sm text-muted-foreground">
            <Highlight text={snippet} />
          </p>
        )}
        {meta}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {tags ?? <span />}
          {actions}
        </div>
      </div>
      {overlay}
    </article>
  );
}

export const ResultCard = React.memo(ResultCardImpl);
