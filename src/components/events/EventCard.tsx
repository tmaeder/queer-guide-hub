import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatExpectedMonth, isDateProjected } from '@/lib/event-time';
import { eventDateAvailable, eventStateLabel } from '@/lib/eventStatus';
import { formatEventPrice } from '@/lib/eventPrice';
import { Card } from '@/components/ui/card';
import { eventTypeIcon } from './eventTypeIcon';
import { useEventTypeLabel } from '@/lib/eventTypes';
import { StationBadge } from '@/components/ui/StationBadge';
import { Calendar, MapPin, iconSlug } from '@/components/icons';
import type { Database } from '@/integrations/supabase/types';
import { format } from 'date-fns';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { useEntityTripStatus } from '@/hooks/useEntityTripStatus';
import { useActiveTrip } from '@/hooks/useActiveTrip';
import { rangesOverlap } from '@/components/trips/tripOverlap';
import { isMeaningfulTag } from '@/utils/eventText';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { Image } from '@/components/ui/Image';
import { SocialSignalBar } from '@/components/social/SocialSignalBar';
import { TagChipRow } from '@/components/tags/TagChipRow';
import { useKinkCardTags } from '@/hooks/useKinkFilterTerms';
import { SignalIcons } from '@/components/social/signalIcons';
import { QuietAddToTripButton } from '@/components/trips/QuietAddToTripButton';
import type { EventSocialSignal } from '@/hooks/useEventSocialSignals';
import { localizedField, type I18nMap } from '@/lib/localizeContent';
import { ProgrammePeek } from './ProgrammePeek';

type Event = Database['public']['Tables']['events']['Row'] & {
  /** Children under this umbrella (trigger-maintained, migration 99991795346462). */
  programme_size?: number | null;
  parent?: { id: string; slug: string | null; title: string } | null;
  venues?: {
    id: string;
    name: string;
    address: string;
    city: string;
    state: string | null;
    country: string;
    phone: string | null;
    website: string | null;
    email: string | null;
  } | null;
};

interface EventCardProps {
  event?: Event & {
    attendee_count?: number;
    event_attendees?: Array<{ status: string }>;
  };
  loading?: boolean;
  onViewDetails?: (event: Event) => void;
  onUpdateAttendance?: (eventId: string, status: 'going' | 'interested' | 'not_going') => void;
  /**
   * Optional pre-fetched social signal (friend counts) for this event.
   * List parents that already call useEventSocialSignals can pass the
   * matching row; cards left without this prop still surface the
   * attending_count chip from the event payload alone.
   */
  socialSignal?: EventSocialSignal;
}

function formatEventDate(startDate: string, endDate?: string | null) {
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;
  if (end && format(start, 'yyyy-MM-dd') !== format(end, 'yyyy-MM-dd')) {
    if (format(start, 'yyyy') === format(end, 'yyyy')) {
      return `${format(start, 'MMM d')} – ${format(end, 'MMM d')}`;
    }
    return `${format(start, 'MMM d, yyyy')} – ${format(end, 'MMM d, yyyy')}`;
  }
  return format(start, 'MMM d');
}

export const EventCard = memo(function EventCard({
  event,
  loading = false,
  socialSignal,
}: EventCardProps) {
  const { t, i18n } = useTranslation();
  // Display title only. Sites that seed an admin editor keep the base column.
  const title = localizedField(event?.title, event?.title_i18n as I18nMap, i18n.language);
  const { data: tripStatus } = useEntityTripStatus('event', event?.id);
  const { activeTrip } = useActiveTrip();
  const cardTags = useKinkCardTags(event?.tags);
  const overlapsActiveTrip =
    !!activeTrip &&
    !tripStatus?.isInTrip &&
    rangesOverlap(
      { start_date: event?.start_date, end_date: event?.end_date },
      { start_date: activeTrip.start_date, end_date: activeTrip.end_date },
    );
  const isPast = !!event && new Date(event.end_date ?? event.start_date) < new Date();
  const status = event && eventStateLabel(event);
  const resolvedImage = resolveEntityImage('event', event ?? null).url;

  const priceDisplay = formatEventPrice(event);

  // Single overlay slot — priority order
  type Overlay = { label: string; variant: 'past' | 'trip' | 'overlap' | 'featured' };
  const overlay: Overlay | null = isPast
    ? { label: t('events.past', 'Past'), variant: 'past' }
    : tripStatus?.isInTrip
      ? { label: t('events.inTrip', 'In trip'), variant: 'trip' }
      : overlapsActiveTrip
        ? { label: t('events.duringYourTrip', 'During your trip'), variant: 'overlap' }
        : event?.is_featured
          ? { label: t('events.featured', 'Featured'), variant: 'featured' }
          : null;

  const overlayClass =
    overlay?.variant === 'past'
      ? 'bg-muted text-muted-foreground'
      : overlay?.variant === 'trip'
        ? 'bg-foreground text-background'
        : overlay?.variant === 'overlap'
          ? 'bg-background text-foreground border border-border'
          : 'bg-foreground/80 text-background';

  const locationLabel = event
    ? [event.venues?.name || event.venue_name, event.city].filter(Boolean).join(', ')
    : '';

  const eventTypeTag = event && isMeaningfulTag(event.event_type) ? event.event_type : null;
  const typeIcon = eventTypeIcon(eventTypeTag);
  const glyph = iconSlug(typeIcon) ?? 'events';
  const eventTypeLabel = useEventTypeLabel(eventTypeTag);

  return (
    <div>
      {loading || !event ? (
        <PageLoadingState count={1} />
      ) : (
        <CardHoverEffect>
          <Card hoverable="group" className="overflow-hidden">
            <Image
              src={resolvedImage}
              alt={title}
              aspect="card"
              imageRole="cover"
              fallbackEntityType="event"
              fallbackIcon={typeIcon}
              fallbackKey={event.id}
            >
              {overlay && (
                <div
                  className={`absolute top-2 left-2 px-2 py-0.5 rounded-badge text-2xs font-semibold uppercase tracking-wider ${overlayClass}`}
                >
                  {overlay.label}
                </div>
              )}

              {/* One pill for both card actions: favourite and add-to-trip. */}
              <div className="absolute top-2 right-2 z-10 flex items-center rounded-element bg-background/90 shadow-soft">
                {!isPast && eventDateAvailable(event) && (
                  <QuietAddToTripButton
                    variant="icon"
                    entity={{
                      type: 'event',
                      id: event.id,
                      name: event.title,
                      latitude: event.latitude ? Number(event.latitude) : null,
                      longitude: event.longitude ? Number(event.longitude) : null,
                      city_id: event.city_id ?? null,
                      country_id: event.country_id ?? null,
                      address: event.address ?? null,
                      category: event.event_type ?? null,
                    }}
                  />
                )}
                {/* Scoped to the heart: a wrapper around the trip button would also
                    swallow clicks bubbling up from its dialog through the portal. */}
                <span
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  role="presentation"
                >
                  <FavoriteButton itemId={event.id} type="event" size="tap" />
                </span>
              </div>
            </Image>

            <div
              className={
                resolvedImage ? 'px-4 pb-4 group-has-[[data-fallback=station]]/card:pt-4' : 'p-4'
              }
            >
              {/* Photo cards carry the type's mark on the seam; an image-less
                  card already shows it in the plate's station disc. */}
              {resolvedImage && <StationBadge glyph={glyph} className="-mt-8 mb-2" />}
              {eventTypeTag && (
                <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground truncate">
                  {eventTypeLabel}
                </p>
              )}
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="text-title font-bold leading-tight truncate flex-1 min-w-0">
                  {title}
                </h3>
                {priceDisplay && (
                  <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">
                    {priceDisplay}
                  </span>
                )}
              </div>
              {status && <p className="mt-1 text-xs font-semibold">{status}</p>}
              {event.parent && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('events.partOfEdition', 'Part of {{name}}', { name: event.parent.title })}
                </p>
              )}
              <p className="mt-1 flex min-w-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                <Calendar size={12} className="shrink-0" aria-hidden />
                <span className="shrink-0">
                  {isDateProjected(event)
                    ? t('events.dateExpected', 'Expected {{month}}', {
                        month: formatExpectedMonth(event.start_date, i18n.language || 'en'),
                      })
                    : formatEventDate(event.start_date, event.end_date)}
                </span>
                {/* This card stands for a whole recurring series (see migration
                    20320201100000). Without saying so it silently hides the other
                    dates; the count is what makes the collapse honest rather than
                    a disappearance. */}
                {typeof event.series_size === 'number' && event.series_size > 1 && (
                  <span className="shrink-0">
                    {' · '}
                    {t('events.card.moreDates', '+{{count}} more dates', {
                      count: event.series_size - 1,
                    })}
                  </span>
                )}
                {locationLabel && (
                  <>
                    <MapPin size={12} className="ms-1.5 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">{locationLabel}</span>
                  </>
                )}
              </p>
              {/* A festival: the feed hides its children, so the card says how many
                  there are and opens them. */}
              {typeof event.programme_size === 'number' && event.programme_size > 0 && (
                <div className="mt-1">
                  <ProgrammePeek
                    eventId={event.id}
                    slug={event.slug}
                    count={event.programme_size}
                  />
                </div>
              )}
              {cardTags.length > 0 && (
                <TagChipRow tags={cardTags} max={4} size="sm" className="mt-2" linkless />
              )}
              <SocialSignalBar
                className="mt-2"
                signals={[
                  {
                    icon: SignalIcons.friends,
                    count: socialSignal?.friends_going ?? 0,
                    label: t('social.friendsGoing', 'friends going'),
                  },
                  {
                    icon: SignalIcons.going,
                    count: socialSignal?.attending_count ?? event.attendee_count ?? 0,
                    label: t('social.going', 'going'),
                  },
                ]}
              />
            </div>
          </Card>
          {/* Card-wide click target. Overlay sibling (not a wrapper) so the card's
              buttons and chips are never nested inside an <a>. `no-underline` is
              load-bearing: `li a:not(.no-underline)` in index.css forces position:relative. */}
          <LocalizedLink
            to={`/events/${event.slug}`}
            aria-label={title}
            className="absolute inset-0 rounded-container no-underline"
          />
        </CardHoverEffect>
      )}
    </div>
  );
});
