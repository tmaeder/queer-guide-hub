import { packPhotoGrid } from '@/components/ui/photoGrid';
/**
 * One merged "More events" rail for the event detail page. Blends three
 * discovery signals — same-city trending, semantic neighbors (pgvector), and
 * shared-tag matches — into a single deduped grid, each card tagged with the
 * reason it surfaced. Replaces the three separate rails the page used to stack.
 */

import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { RouteBullet } from '@/components/transit/RouteBullet';
import { Badge } from '@/components/ui/badge';
import { Image } from '@/components/ui/Image';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchSimilar, fetchTrending, type SearchHit } from '@/lib/searchClient';
import { fetchRelatedByTagsClient } from '@/hooks/useRelatedByTags';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { useEventDates } from '@/hooks/useEventDates';
import { linkedEventCities } from '@/hooks/linkedEventCities';
import {
  dropUnavailableEvents,
  eventDateLine,
  orderRelatedEvents,
  type RelatedCurrentEvent,
} from '@/lib/eventDateLine';
import { useTrackClick } from '@/hooks/useSearchActions';

type Reason = 'Same city' | 'Similar vibe' | 'Shared tags';

interface MergedCard {
  id: string;
  slug: string;
  title: string;
  city?: string | null;
  country?: string | null;
  imageUrl?: string | null;
  optimizedUrl?: string | null;
  thumbnailUrl?: string | null;
  reason: Reason;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

/** Blend the three sources; first reason to claim an event id wins. */
async function fetchMergedEvents(
  eventId: string,
  city: string | null | undefined,
  limit: number,
): Promise<MergedCard[]> {
  const [trending, similar, tagged] = await Promise.all([
    city
      ? fetchTrending(['event'], city, limit + 4).catch(() => [] as SearchHit[])
      : Promise.resolve([] as SearchHit[]),
    fetchSimilar({ type: 'event', id: eventId }, limit + 4, ['event']).catch(
      () => [] as SearchHit[],
    ),
    fetchRelatedByTagsClient('event', eventId, limit + 4).catch(() => []),
  ]);

  const out: MergedCard[] = [];
  const seen = new Set<string>([eventId]);
  const push = (c: MergedCard | null) => {
    if (!c || seen.has(c.id) || !c.title) return;
    seen.add(c.id);
    out.push(c);
  };

  // 1) Same-city trending (strongest local signal)
  for (const it of trending) {
    const id = str(it.entity_id) ?? it.id;
    if (!id) continue;
    push({
      id,
      slug: str(it.slug) ?? id,
      title: it.title ?? '',
      city: str(it.city),
      country: str(it.country),
      imageUrl: it.image_url,
      optimizedUrl: it.optimized_url,
      thumbnailUrl: it.thumbnail_url,
      reason: 'Same city',
    });
  }
  // 2) Semantic neighbors
  for (const it of similar) {
    const meta = (it.metadata ?? {}) as Record<string, unknown>;
    const id = str(it.content_id) ?? it.id;
    if (!id) continue;
    push({
      id,
      slug: str(meta.slug) ?? id,
      title: str(meta.title) ?? '',
      city: str(meta.city),
      country: str(meta.country),
      imageUrl: str(meta.image_url),
      optimizedUrl: str(meta.optimized_url),
      thumbnailUrl: str(meta.thumbnail_url),
      reason: 'Similar vibe',
    });
  }
  // 3) Shared tags
  for (const it of tagged) {
    if (it.type !== 'event') continue;
    push({
      id: it.id,
      slug: it.slug ?? it.id,
      title: it.title,
      city: it.city,
      country: it.country,
      imageUrl: it.image_url,
      reason: 'Shared tags',
    });
  }

  // A few spare: merged events and duplicates of the current one are dropped once the rows load.
  const cards = out.slice(0, limit + 3);
  const cities = await linkedEventCities(cards.map((c) => c.id));
  return cards.map((c) => (cities.has(c.id) ? { ...c, city: cities.get(c.id) } : c));
}

interface Props {
  eventId: string;
  city?: string | null;
  limit?: number;
  className?: string;
  compact?: boolean;
  /** The page's own event, so a same-title same-date listing is not offered as an alternative. */
  current?: RelatedCurrentEvent;
}

export function EventMoreEvents({
  eventId,
  city,
  limit = 8,
  className,
  compact = false,
  current,
}: Props) {
  const { t, i18n } = useTranslation();
  const trackClick = useTrackClick();
  const { data, isLoading } = useQuery({
    queryKey: ['event-more-events', eventId, city ?? null, limit],
    queryFn: () => fetchMergedEvents(eventId, city, limit),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: dates, isLoading: datesLoading } = useEventDates((data ?? []).map((e) => e.id));
  const dateLine = (id: string) =>
    eventDateLine(dates?.get(id), i18n.language, (key, fallback, options) =>
      options ? t(key, { ...options, defaultValue: fallback }) : t(key, fallback),
    );
  const listed = data && dropUnavailableEvents(data, dates);
  const cards = listed
    ? (current ? orderRelatedEvents(listed, dates, current) : listed).slice(0, limit)
    : listed;

  if (isLoading || datesLoading) {
    return (
      <section className={className} aria-label="More events">
        <h2 className="mb-4 text-title font-bold">More events</h2>
        <div ref={packPhotoGrid} className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: limit }).map((_, i) => (
            <Skeleton
              key={i}
              className={compact ? 'h-16 rounded-element' : 'h-48 rounded-element'}
            />
          ))}
        </div>
      </section>
    );
  }

  if (!cards || cards.length === 0) return null;

  if (compact) {
    return (
      <section className={className} aria-label="More events">
        <h2 className="mb-2 text-body-lg font-bold">
          {t('events.detail.moreStops', 'Where to next?')}
        </h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {cards.map((event) => (
            <LocalizedLink
              key={event.id}
              to={`/events/${event.slug}`}
              onClick={() =>
                trackClick({ type: 'event', id: event.id }, 'similar', { reason: event.reason })
              }
              className="flex min-w-0 items-center gap-2 rounded-element p-2 text-inherit no-underline hover:bg-muted"
            >
              <RouteBullet type="event" size={28} />
              <div className="min-w-0">
                <p className="line-clamp-2 text-13 font-bold leading-snug">{event.title}</p>
                <p className="truncate text-2xs text-muted-foreground">
                  {[
                    dateLine(event.id),
                    event.city,
                    t(
                      `events.detail.relatedReason.${event.reason === 'Same city' ? 'city' : event.reason === 'Similar vibe' ? 'similar' : 'tags'}`,
                      event.reason,
                    ),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </LocalizedLink>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className={className} aria-label="More events">
      <h2 className="mb-4 text-title font-bold">More events</h2>
      <div ref={packPhotoGrid} className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {cards.map((c) => {
          const location = [c.city, c.country].filter(Boolean).join(', ');
          return (
            <LocalizedLink
              key={c.id}
              to={`/events/${c.slug}`}
              onClick={() =>
                trackClick({ type: 'event', id: c.id }, 'similar', { reason: c.reason })
              }
              className="group flex flex-col overflow-hidden rounded-element bg-surface-container no-underline text-inherit transition-colors"
            >
              <div className="w-full">
                <Image
                  imageUrl={isValidImageUrl(c.imageUrl) ? c.imageUrl : null}
                  optimizedUrl={c.optimizedUrl}
                  thumbnailUrl={c.thumbnailUrl}
                  preferThumb
                  alt=""
                  aspect="card"
                  imageRole="thumb"
                  rounded="none"
                  fallbackEntityType="event"
                  fallbackKey={c.id}
                />
                <Badge variant="soft" className="mx-4 mt-4 text-2xs">
                  {c.reason}
                </Badge>
              </div>
              <div className="flex flex-col gap-1.5 p-4">
                <span className="line-clamp-2 text-15 font-medium leading-snug">{c.title}</span>
                {dateLine(c.id) && <span className="text-2xs font-bold">{dateLine(c.id)}</span>}
                {location && (
                  <span className="truncate text-2xs text-muted-foreground">{location}</span>
                )}
              </div>
            </LocalizedLink>
          );
        })}
      </div>
    </section>
  );
}
