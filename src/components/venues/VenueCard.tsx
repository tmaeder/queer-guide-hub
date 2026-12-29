import { venueCategoryIcon } from './venueCategoryIcon';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/card';
import { Image } from '@/components/ui/Image';
import { MapPin, BadgeCheck, iconSlug } from '@/components/icons';
import type { Database } from '@/integrations/supabase/types';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { LoadingRegion } from '@/components/ui/loading-region';
import { SkeletonCard } from '@/components/ui/skeleton';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { SocialSignalBar } from '@/components/social/SocialSignalBar';
import { SignalIcons } from '@/components/social/signalIcons';
import { QuietAddToTripButton } from '@/components/trips/QuietAddToTripButton';
import { TagChipRow } from '@/components/tags/TagChipRow';
import { useKinkCardTags } from '@/hooks/useKinkFilterTerms';
import { getVenueVisual } from '@/lib/venueVisual';
import { useVenueCategoryLabel } from '@/lib/venueCategories';
import { StationBadge } from '@/components/ui/StationBadge';
import { localizedField, type I18nMap } from '@/lib/localizeContent';
import { isOpenNow } from '@/utils/openingHours';
import { cardPlaceLabel } from '@/lib/cardPlaceLabel';
import { dropCategoryTags } from '@/lib/venueCardTags';
import { descriptionSummary } from '@/lib/descriptionText';

type Venue = Database['public']['Tables']['venues']['Row'];

interface VenueCardProps {
  venue?: Venue & {
    venue_reviews?: Array<{ rating: number }>;
  };
  loading?: boolean;
  coverAspect?: 'card' | 'hero';
  onViewDetails?: (venue: Venue) => void;
  onAmenityClick?: (amenity: string) => void;
  onServiceClick?: (service: string) => void;
  onTagClick?: (tag: string) => void;
  /**
   * Optional pre-fetched social signal for this venue. Parents that batch
   * useVenueSocialSignals can pass the matching row to avoid N+1 fetches.
   */
  socialSignal?: { friends_saved: number; trip_usage: number };
}

function VenueCardImpl({
  venue,
  loading = false,
  coverAspect = 'card',
  socialSignal,
}: VenueCardProps) {
  const { t, i18n } = useTranslation();
  const visual = getVenueVisual(venue);
  const categoryIcon = venueCategoryIcon(venue?.category);
  const glyph = iconSlug(categoryIcon) ?? 'pin';
  const categoryLabel = useVenueCategoryLabel(venue?.category ?? null);
  const openNow = venue ? isOpenNow(venue.hours) : null;
  const priceTier =
    typeof venue?.price_range === 'number' && venue.price_range > 0
      ? '$'.repeat(Math.min(4, Math.max(1, venue.price_range)))
      : null;
  const isVerified = venue?.verified === true;
  const isClosed = !!venue?.closed_at && new Date(venue.closed_at) <= new Date();
  const topTags = dropCategoryTags(useKinkCardTags(venue?.tags), venue?.category);
  const locationLabel = venue ? cardPlaceLabel(venue, i18n.language || 'en') : '';

  // Single overlay slot — priority order
  const overlay: { label: string; variant: 'closed' | 'open' } | null = isClosed
    ? { label: t('venues.closed', 'Closed'), variant: 'closed' }
    : openNow === true
      ? { label: t('venues.openNow', 'Open now'), variant: 'open' }
      : null;

  return (
    <div>
      {loading || !venue ? (
        <LoadingRegion>
          <SkeletonCard aspect={coverAspect} />
        </LoadingRegion>
      ) : (
        <CardHoverEffect>
          <Card hoverable="group" className="overflow-hidden">
            <Image
              src={visual.src}
              fit={visual.fit}
              plate={visual.plate ?? undefined}
              alt={venue.name}
              aspect={coverAspect}
              imageRole="cover"
              fallbackEntityType="venue"
              fallbackIcon={categoryIcon}
              fallbackKey={venue.id}
            >
              {overlay && (
                <div
                  className={
                    overlay.variant === 'closed'
                      ? 'absolute top-2 left-2 px-2 py-0.5 rounded-badge text-2xs font-semibold uppercase tracking-wider bg-destructive text-destructive-foreground'
                      : 'absolute top-2 left-2 px-2 py-0.5 rounded-badge text-2xs font-semibold uppercase tracking-wider bg-foreground/80 text-background'
                  }
                >
                  {overlay.label}
                </div>
              )}

              {/* One pill for both card actions: favourite and add-to-trip. */}
              <div className="absolute top-2 right-2 z-10 flex items-center rounded-element bg-background/90 shadow-soft">
                <QuietAddToTripButton
                  variant="icon"
                  entity={{
                    type: 'venue',
                    id: venue.id,
                    name: venue.name,
                    latitude: venue.latitude ? Number(venue.latitude) : null,
                    longitude: venue.longitude ? Number(venue.longitude) : null,
                    city_id: venue.city_id ?? null,
                    country_id: venue.country_id ?? null,
                    address: venue.address ?? null,
                    category: venue.category ?? null,
                  }}
                />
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
                  <FavoriteButton itemId={venue.id} type="venue" size="tap" />
                </span>
              </div>
            </Image>

            <div
              className={
                visual.src ? 'px-4 pb-4 group-has-[[data-fallback=station]]/card:pt-4' : 'p-4'
              }
            >
              {/* A card with a photo carries its mark on the seam; an image-less
                  card already has it in the plate's station disc. */}
              {visual.src && <StationBadge glyph={glyph} className="-mt-8 mb-2" />}
              {venue.category && (
                <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground truncate">
                  {categoryLabel}
                </p>
              )}
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="text-title font-bold leading-tight truncate flex-1 min-w-0">
                  {venue.name}
                  {isVerified && (
                    <BadgeCheck
                      aria-label={t('venues.verified', 'Verified')}
                      size={14}
                      className="inline ml-1 text-foreground/60 align-middle"
                    />
                  )}
                </h3>
                {priceTier && (
                  <span
                    aria-label={`Price tier ${priceTier}`}
                    className="text-xs font-medium text-muted-foreground tabular-nums shrink-0"
                  >
                    {priceTier}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground truncate">
                {locationLabel || (
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={12} />
                    {t('venues.locationUnknown', 'Location unknown')}
                  </span>
                )}
              </p>
              {(() => {
                const blurb = descriptionSummary(
                  localizedField(
                    venue.description,
                    venue.description_i18n as I18nMap,
                    i18n.language,
                  ),
                )
                  .split(/(?<=[.!?])\s+/)[0]
                  ?.trim();
                if (!blurb || blurb.length < 12) return null;
                return <p className="mt-2 text-13 text-muted-foreground line-clamp-2">{blurb}</p>;
              })()}
              {topTags.length > 0 && (
                <TagChipRow tags={topTags} max={4} size="sm" className="mt-2" linkless />
              )}
              {socialSignal && (
                <SocialSignalBar
                  className="mt-4"
                  signals={[
                    {
                      icon: SignalIcons.friends,
                      count: socialSignal.friends_saved,
                      label: t('social.friendsSaved', 'friends saved'),
                    },
                    {
                      icon: SignalIcons.trip,
                      count: socialSignal.trip_usage,
                      label: t('social.inTrips', 'in trips'),
                    },
                  ]}
                />
              )}
            </div>
          </Card>
          {/* Card-wide click target — overlay sibling, never a wrapper (see EventCard). */}
          <LocalizedLink
            to={`/venues/${venue.slug}`}
            aria-label={venue.name}
            className="absolute inset-0 rounded-container no-underline"
          />
        </CardHoverEffect>
      )}
    </div>
  );
}

export const VenueCard = memo(VenueCardImpl);
