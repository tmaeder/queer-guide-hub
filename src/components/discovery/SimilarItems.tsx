/**
 * "More like this" — semantic neighbors of a given entity from pgvector ANN.
 * Drop into any detail page bottom.
 */

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { localizedCountryName } from '@/lib/localizedCountryName';
import { Waypoints } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { detailHref } from '@/lib/searchRoutes';
import { useTrackClick, type Entity } from '@/hooks/useSearchActions';
import { useSimilarQuery } from '@/hooks/useDiscoveryQueries';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { ScrollReveal } from '@/components/animation/ScrollReveal';
import { SkeletonCrossfade } from '@/components/effects';
import { Image } from '@/components/ui/Image';
import { type FallbackTheme } from '@/utils/fallbackImages';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { CityPicture } from '@/components/places/CityPicture';
import { cityPictureHasBadge } from '@/components/places/cityPictureHasBadge';
import { StationBadge } from '@/components/ui/StationBadge';
import { contentTypeGlyph } from '@/lib/cardGlyphs';
import { Badge } from '@/components/ui/badge';
import { useNewsCategories } from '@/hooks/useNews';
import { venueCategoryFallbackLabel } from '@/lib/venueCategories';

interface Props {
  entity: Entity;
  limit?: number;
  title?: string;
  /** Display name of the source entity — labels the center node in /explore/connections. */
  entityTitle?: string;
  className?: string;
  /**
   * Restrict results to specific content types. Default behavior keeps the
   * cross-type semantic neighbors (matches legacy callers). Pass a single-
   * element array (e.g. `['personality']`) on detail pages where mixing in
   * scraped articles or other entity kinds would be misleading.
   */
  contentTypes?: string[];
  /** Called with the `type:id` keys this rail shows, so a sibling rail can
   *  avoid repeating them. */
  onItemsChange?: (keys: string[]) => void;
}

function fallbackTheme(type: string): FallbackTheme {
  switch (type) {
    case 'venue':
      return 'venue';
    case 'event':
      return 'event';
    case 'hotel':
      return 'hotel';
    case 'news':
      return 'news';
    case 'marketplace':
      return 'marketplace';
    case 'personality':
    case 'person':
      return 'person';
    default:
      return 'place';
  }
}

interface SimItem {
  content_type: string;
  content_id: string;
  score: number;
  metadata: {
    title?: string;
    city?: string;
    country?: string;
    category?: string;
    slug?: string;
    image_url?: string;
    optimized_url?: string | null;
    thumbnail_url?: string | null;
    tags?: string[];
  };
}

export function SimilarItems({
  entity,
  limit = 6,
  title = 'More like this',
  entityTitle,
  className,
  contentTypes,
  onItemsChange,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en';
  const newsCategories = useNewsCategories();
  // `metadata.category` is a slug ("rights-legal"); show its display name.
  const categoryLabel = (slug?: string) =>
    newsCategories.find((c) => c.slug === slug)?.name ?? venueCategoryFallbackLabel(slug);
  const trackClick = useTrackClick();
  const { data, isError: error } = useSimilarQuery(entity, limit, contentTypes, (hits, types) => {
    let next = hits as unknown as SimItem[];
    // Defensive: trim any off-type leakage when restricting types.
    if (types) next = next.filter((r) => types.includes(r.content_type));
    // D2: never include the current entity in "More like this".
    next = next.filter((r) => !(r.content_type === entity.type && r.content_id === entity.id));
    // Drop duplicate (content_type, content_id) hits.
    const seen = new Set<string>();
    next = next.filter((r) => {
      const k = `${r.content_type}:${r.content_id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // Drop unlinkable (slug-less) hits HERE, before the empty check below:
    // filtering them only at render left a heading over an empty rail.
    next = next.filter((r) =>
      detailHref({
        type: r.content_type,
        slug: r.metadata?.slug,
        id: r.content_id,
        title: r.metadata?.title,
      }),
    );
    return next.slice(0, limit);
  });
  const items = data ?? null;
  const shownKeys = (items ?? []).map((r) => `${r.content_type}:${r.content_id}`).join(',');
  useEffect(() => {
    onItemsChange?.(shownKeys ? shownKeys.split(',') : []);
  }, [onItemsChange, shownKeys]);

  if (error) return null;
  if (items?.length === 0) return null;

  return (
    <ScrollReveal direction="up">
      <section className={className} aria-label={title}>
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-title font-semibold">{title}</h2>
          <LocalizedLink
            to={`/explore/connections?type=${encodeURIComponent(entity.type)}&id=${encodeURIComponent(entity.id)}${entityTitle ? `&title=${encodeURIComponent(entityTitle)}` : ''}`}
            className="text-13 text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1 shrink-0"
          >
            <Waypoints className="h-3.5 w-3.5" aria-hidden="true" />
            {t('connections.explore')}
          </LocalizedLink>
        </div>
        {/* The rail is a vector neighbour search over each item's name,
            description, tags and place; say so rather than implying a closer tie. */}
        <p className="mb-4 mt-1 text-13 text-muted-foreground">
          {t('discovery.similar.reason', 'Picked for similar descriptions, tags and places.')}
        </p>
        <ScrollArea className="w-full whitespace-nowrap">
          <SkeletonCrossfade
            loading={!items}
            skeleton={
              <div className="flex gap-4 overflow-hidden pb-4">
                {Array.from({ length: limit }).map((_, i) => (
                  <Skeleton key={i} className="h-56 w-56 shrink-0 rounded-container" />
                ))}
              </div>
            }
          >
            <div className="flex gap-4 pb-4">
              {items
                ?.map((it) => {
                  // Strict: only link items with a canonical slug — a slug-less
                  // (UUID-only) neighbor is dropped, never linked to a
                  // /type/<uuid> URL that 404s.
                  const to = detailHref({
                    type: it.content_type,
                    slug: it.metadata?.slug,
                    id: it.content_id,
                    title: it.metadata?.title,
                  });
                  if (!to) return null;
                  const imageUrl = isValidImageUrl(it.metadata?.image_url)
                    ? (it.metadata!.image_url as string)
                    : null;
                  const glyph = contentTypeGlyph(it.content_type, it.metadata?.category);
                  const isCity = it.content_type === 'city';
                  // A photo (or a city's own transit network) is a picture, so the
                  // mark sits on the seam; the station plate already draws it.
                  const badge =
                    entity.type === 'news'
                      ? false
                      : isCity
                        ? cityPictureHasBadge(it.metadata?.slug, imageUrl)
                        : Boolean(imageUrl);
                  return (
                    <LocalizedLink
                      key={`${it.content_type}:${it.content_id}`}
                      to={to}
                      className={`group shrink-0 no-underline ${entity.type === 'news' ? 'w-72' : 'w-56'}`}
                      onClick={() =>
                        trackClick({ type: it.content_type, id: it.content_id }, 'similar', {
                          score: it.score,
                          source_entity: entity,
                        })
                      }
                    >
                      <Card
                        className={`h-full overflow-hidden whitespace-normal ${entity.type === 'news' ? 'rounded-panel' : ''}`}
                      >
                        {isCity ? (
                          <CityPicture
                            id={it.content_id}
                            slug={it.metadata?.slug}
                            name={it.metadata?.title ?? ''}
                            glyph={glyph}
                            imageUrl={imageUrl}
                          />
                        ) : (
                          <Image
                            backdrop
                            imageUrl={imageUrl}
                            optimizedUrl={it.metadata?.optimized_url}
                            thumbnailUrl={it.metadata?.thumbnail_url}
                            preferThumb
                            alt=""
                            aspect="card"
                            imageRole="thumb"
                            collapseWhenMissing={entity.type === 'news'}
                            rounded="top"
                            fallbackEntityType={fallbackTheme(it.content_type)}
                            fallbackGlyph={glyph}
                            fallbackKey={it.content_id}
                          />
                        )}
                        <div
                          className={
                            badge
                              ? 'px-4 pb-4 group-has-[[data-fallback=station]]/card:pt-4'
                              : 'p-4'
                          }
                        >
                          {badge && <StationBadge glyph={glyph} className="-mt-8 mb-2" />}
                          <div
                            className={`text-title font-bold leading-tight ${entity.type === 'news' ? 'break-words' : 'truncate'}`}
                          >
                            {(it.content_type === 'country'
                              ? localizedCountryName(it.metadata?.title, locale)
                              : it.metadata?.title) || it.metadata?.slug?.replace(/-/g, ' ')}
                          </div>
                          {(() => {
                            const place = [
                              it.metadata?.city,
                              it.metadata?.country === it.metadata?.title
                                ? undefined
                                : localizedCountryName(it.metadata?.country, locale),
                            ]
                              // A country's own `country` is its name; repeating
                              // the title as a subtitle says nothing.
                              .filter((v) => v && v !== it.metadata?.title)
                              .join(', ');
                            if (place)
                              return (
                                <div className="mt-1 text-13 text-muted-foreground truncate">
                                  {place}
                                </div>
                              );
                            const label = categoryLabel(it.metadata?.category);
                            return label ? (
                              <Badge variant="secondary" className="mt-2 max-w-full truncate">
                                {label}
                              </Badge>
                            ) : null;
                          })()}
                        </div>
                      </Card>
                    </LocalizedLink>
                  );
                })
                .filter(Boolean)}
            </div>
          </SkeletonCrossfade>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </section>
    </ScrollReveal>
  );
}
