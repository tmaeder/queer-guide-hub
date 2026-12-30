import { useTranslation } from 'react-i18next';
import { bookingProviderName } from '@/lib/bookingProvider';
import { ScrollReveal } from '@/components/animation/ScrollReveal';
import { ParallaxHero } from '@/components/effects/ParallaxHero';
import {
  Star,
  MapPin,
  Phone,
  Globe,
  Mail,
  DollarSign,
  ExternalLink,
  Shield,
} from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ReportButton } from '@/components/moderation/ReportButton';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { AmenityDisplay } from '@/components/venues/AmenityDisplay';
import { Editable } from '@/components/admin/inline/Editable';
import { EntityMap } from '@/components/map/EntityMap';
import { useNearbyMapPoints } from '@/hooks/useNearbyMapPoints';
import { useTagPreviews } from '@/hooks/useTagPreviews';
import { TagChipRow } from '@/components/tags/TagChipRow';

/**
 * Resolve a hotel's raw `tags[]` slugs through the glossary, keeping only the ones
 * that are still active.
 *
 * `hotels.tags` holds misterb&b import artifacts that were never run through a
 * controlled vocabulary the way `venues.tags` are, and 5 of the 8 slugs in this corpus
 * are `status='deprecated'`: misterbandb, local-tips, lgbtq-venues-nearby, gay-district
 * and power-host — the last of which a reader hit head-on ("what is a Power-Host?").
 * fetchTagPreviews already filters `status='active'`, so asking the glossary drops them
 * and returns display names at the same time. A denylist const would work today and rot
 * the next time the glossary moves.
 */
export function useHotelVisibleTags(tags: string[] | null | undefined) {
  const { data } = useTagPreviews(tags ?? []);
  return (data ?? []).map((p) => ({ tag: p.slug, name: p.name }));
}
import { getHotelGallery, getHotelPhotosToShow } from './hotelPhotosUtil';
import { AFFILIATE_REL, tagKnownAffiliateUrl } from '@/lib/affiliate/links';
import { AffiliateDisclosure } from '@/components/marketplace/AffiliateDisclosure';
import { formatPhoneDisplay, formatPhoneHref } from '@/lib/formatPhone';
import type { Database } from '@/integrations/supabase/types';
import { getFallbackImage } from '@/utils/fallbackImages';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { buildPlaceChain } from '@/config/breadcrumbs';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';
import { TripAction } from '@/components/trips/TripAction';
import { contactEmail } from '@/lib/entityContact';

type Hotel = Database['public']['Tables']['hotels']['Row'];
export type HotelWithRelations = Hotel & {
  // `slug` is what makes the breadcrumb's city/country crumbs clickable. The
  // join selected `id, name` only, so the trail rendered "Spain" and
  // "Barcelona" as dead text while every other detail type linked them.
  cities?: { id: string; name: string; slug?: string | null } | null;
  countries?: { id: string; name: string; slug?: string | null } | null;
};

/**
 * Hotels / Country / City / Name — the same shape venues and villages publish,
 * and pulled out of the page for the same reason theirs are: so the trail is
 * assertable without mounting the whole detail route.
 *
 * The FK row supplies the LINK; `hotels.country`/`hotels.city` free text is a
 * label-only fallback. A row with no city record has nothing to point at, and
 * a crumb with no target beats a guessed slug that 404s.
 */
export function buildHotelBreadcrumbs(
  hotel: HotelWithRelations,
  t: TFunction,
): Array<{ label: ReactNode; href?: string }> {
  return [
    { label: t('breadcrumb.hotels', 'Hotels'), href: '/hotels' },
    ...buildPlaceChain({
      countryName: hotel.countries?.name || hotel.country || null,
      countrySlug: hotel.countries?.slug || hotel.countries?.id || null,
      cityName: hotel.cities?.name || hotel.city || null,
      citySlug: hotel.cities?.slug || hotel.cities?.id || null,
    }),
    { label: hotel.name },
  ];
}

const TYPE_LABELS: Record<string, string> = {
  hotel: 'Hotel',
  bnb: 'B&B',
  hostel: 'Hostel',
  guesthouse: 'Guesthouse',
  apartment: 'Apartment',
  resort: 'Resort',
  other: 'Other',
};

export { bookingProviderName };

type HotelLinks = {
  booking_url?: string | null;
  website?: string | null;
  liveness_status?: string | null;
};

/**
 * hotel-liveness-checker probes booking_url, else website, and stores the
 * result once. A 404/410 (`dead_link`) therefore describes booking_url when
 * one is set, otherwise the website. Bot walls and timeouts never hide a link.
 */
export function liveBookingUrl(hotel: HotelLinks): string | null {
  if (!hotel.booking_url) return null;
  return hotel.liveness_status === 'dead_link' ? null : hotel.booking_url;
}

export function websiteIsDead(hotel: HotelLinks): boolean {
  return !hotel.booking_url && hotel.liveness_status === 'dead_link';
}

/**
 * Tags that say nothing on a hotel page: every listing in this directory is
 * LGBTQ+-friendly by inclusion (`hotels.lgbtq_friendly` is true on all rows),
 * so "Gay-Friendly" and "LGBTQ-Friendly" chips filled the rail while the stay
 * facts were absent.
 */
const REDUNDANT_HOTEL_TAGS = new Set(['lgbtq-friendly', 'gay-friendly', 'queer-friendly']);

export function informativeHotelTags<T extends { tag: string }>(tags: T[]): T[] {
  return tags.filter((t) => !REDUNDANT_HOTEL_TAGS.has(t.tag));
}

interface HeroProps {
  hotel: HotelWithRelations;
  cityName: string;
  countryName: string;
  tripCount?: number;
  isInTrip?: boolean;
  onContentUpdated?: () => void;
}

/** Hotel types for which `star_rating` is a hotel classification. */
export function hasStarClass(hotelType: string | null | undefined): boolean {
  return hotelType === 'hotel' || hotelType === 'resort';
}

export function HotelHero({
  hotel,
  cityName,
  countryName,
  tripCount,
  isInTrip,
  onContentUpdated,
}: HeroProps) {
  const heroImage = getHotelGallery(hotel.images)[0] ?? null;
  const heroFallback = getFallbackImage('hotel', hotel.id);
  // Website is only useful when it points somewhere different than the
  // booking URL — otherwise it's a duplicate of "Book Now".
  const bookingUrl = liveBookingUrl(hotel);
  const showWebsite =
    Boolean(hotel.website) && hotel.website !== hotel.booking_url && !websiteIsDead(hotel);
  const bookingLink = bookingUrl ? tagKnownAffiliateUrl(bookingUrl, 'hotel') : null;
  const provider = bookingProviderName(bookingUrl);
  const { t } = useTranslation();
  return (
    <>
      <div className="flex justify-between items-start flex-wrap gap-4 mb-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            {/* The page's only h1. It was an h4, so the hotel page had no
                top-level heading at all. */}
            <h1 className="break-words font-display text-headline leading-tight md:text-display">
              <Editable
                contentType="hotels"
                recordId={hotel.id}
                field="name"
                value={hotel.name}
                onSaved={onContentUpdated}
              >
                {hotel.name}
              </Editable>
            </h1>
            {hotel.verified && <Shield className="w-5 h-5" />}
          </div>
          <p className="text-muted-foreground">
            {hotel.hotel_type && <>{TYPE_LABELS[hotel.hotel_type] || hotel.hotel_type} &middot; </>}
            {cityName && countryName
              ? `${cityName}, ${countryName}`
              : cityName || countryName || ''}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <TripAction
            intent={{
              kind: 'add_entity',
              entity: {
                type: 'hotel',
                id: hotel.id,
                name: hotel.name,
                latitude: hotel.latitude,
                longitude: hotel.longitude,
                city_id: hotel.city_id,
                country_id: hotel.country_id,
                address: hotel.address,
                category: hotel.hotel_type,
                place_label: cityName || countryName || null,
              },
            }}
            source="hotel-detail"
            variant="card"
          />
          {isInTrip && (
            <Badge variant="secondary">
              In {tripCount} trip{tripCount !== 1 ? 's' : ''}
            </Badge>
          )}
          <ReportButton contentType="hotels" contentId={hotel.id} contentName={hotel.name} />
          <AdminEditButton
            contentType="hotels"
            contentId={hotel.id}
            contentName={hotel.name}
            ownerUserId={hotel.created_by ?? undefined}
            currentData={hotel as Record<string, unknown>}
            onSaved={() => window.location.reload()}
            exportable
          />
          {showWebsite && (
            <Button variant="outline" size="sm" asChild>
              <a href={hotel.website!} target="_blank" rel="noopener noreferrer">
                <Globe className="w-4 h-4 mr-1.5" aria-hidden="true" />
                {t('common.website', 'Website')}
              </a>
            </Button>
          )}
        </div>
      </div>
      {/* The booking decision in one place: the action, who takes the
          booking, and the caveat about rates — the order product pages use
          (seller + outbound action + disclosure together). The caveat used to
          sit under the whole action row, apart from the button it qualifies. */}
      {bookingLink && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Button size="sm" asChild className="self-start sm:self-auto">
            <a
              href={bookingLink.href}
              target="_blank"
              rel={bookingLink.isAffiliate ? AFFILIATE_REL : 'noopener noreferrer'}
            >
              <ExternalLink className="w-4 h-4 mr-1.5" aria-hidden="true" />
              {provider
                ? t('pages.hotelDetail.bookOn', 'Book on {{provider}}', { provider })
                : t('pages.hotelDetail.book', 'Book')}
            </a>
          </Button>
          <p className="text-13 text-muted-foreground">
            {provider
              ? t(
                  'pages.hotelDetail.ratesCheckedAt',
                  'Live rates and availability are shown on {{provider}}.',
                  { provider },
                )
              : t(
                  'pages.hotelDetail.ratesChecked',
                  'Live rates and availability are shown on the booking site.',
                )}
            {bookingLink.isAffiliate && (
              <>
                {' '}
                {t(
                  'pages.hotelDetail.affiliateBooking',
                  'This is an affiliate link; we may earn a commission at no extra cost to you.',
                )}
              </>
            )}
          </p>
        </div>
      )}
      {/* The booking button is a tracked affiliate link on known partners; the
          disclosure sits beside it, not in a page footer. */}
      {bookingLink?.isAffiliate && <AffiliateDisclosure compact className="-mt-2 mb-4" />}
      <div className="flex flex-wrap gap-2">
        {/* Star CLASS only on a hotel or resort. On a private host listing
            (bnb, apartment) the imported value is a guest score — "1.0" to
            "5.0" — and printing it as "5 Stars" sold a spare room as a
            five-star hotel. */}
        {hotel.star_rating && hasStarClass(hotel.hotel_type) && (
          <Badge variant="outline" className="gap-1">
            <Star className="w-3.5 h-3.5" style={{ fill: 'currentColor' }} />
            {`${hotel.star_rating} Stars`}
          </Badge>
        )}
        {hotel.price_range && (
          <Badge variant="outline" className="gap-1">
            <DollarSign className="w-3.5 h-3.5" aria-hidden="true" />
            {t('pages.hotelDetail.priceLevel', 'Indicative price level {{level}}', {
              level: '$'.repeat(hotel.price_range),
            })}
          </Badge>
        )}
        {/* No LGBTQ+ Friendly badge here. `hotels.lgbtq_friendly` is true on 325 of 325
            rows, so it carries zero information, and the `lgbtq-friendly` tag says the
            same thing in the Tags card below — which is how a reader ended up asking why
            LGBTQ-FRIENDLY appears twice on one page. HotelCard.tsx already routes around
            this flag for the same reason. */}
        {/* No location chip: the line under the title already says
            "London, United Kingdom", and so does the breadcrumb. */}
      </div>
      <ParallaxHero className="mt-4 h-48 w-full overflow-hidden rounded-container sm:h-72">
        <img
          loading="lazy"
          src={isValidImageUrl(heroImage) ? heroImage : heroFallback}
          alt={hotel.name}
          referrerPolicy="no-referrer"
          onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
            if ((e.target as HTMLImageElement).src !== heroFallback)
              (e.target as HTMLImageElement).src = heroFallback;
          }}
          className="w-full h-full object-contain"
        />
      </ParallaxHero>
    </>
  );
}

export function HotelOverview({
  hotel,
  t,
  onContentUpdated,
}: {
  hotel: HotelWithRelations;
  t: (k: string, d?: string) => string;
  onContentUpdated?: () => void;
}) {
  const hasMap = typeof hotel.latitude === 'number' && typeof hotel.longitude === 'number';
  const nearby = useNearbyMapPoints({
    lat: typeof hotel.latitude === 'number' ? hotel.latitude : null,
    lng: typeof hotel.longitude === 'number' ? hotel.longitude : null,
    excludeType: 'hotel',
    excludeId: hotel.id,
    enabled: hasMap,
  });
  return (
    <ScrollReveal direction="up">
      <div className="flex flex-col gap-6">
        {hotel.description && (
          <Card>
            <CardHeader>
              <CardTitle as="h2">{t('pages.hotelDetail.about', 'About')}</CardTitle>
            </CardHeader>
            <CardContent>
              <Editable
                contentType="hotels"
                recordId={hotel.id}
                field="description"
                value={hotel.description}
                onSaved={onContentUpdated}
                fieldOverride={{ type: 'textarea' }}
                as="div"
              >
                <p className="whitespace-pre-wrap">
                  <GlossaryLinkedText text={hotel.description} />
                </p>
              </Editable>
            </CardContent>
          </Card>
        )}
        {hotel.queer_safety_notes && (
          <Card>
            <CardHeader>
              {/* Not "Safety Notes": the text is the listing's host tips and
                  nearby venues (regenerated from amenity signals), which is not
                  a safety assessment of the stay or the area. */}
              <CardTitle as="h2">
                {t('pages.hotelDetail.listingNotes', 'Host tips and neighbourhood')}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <p className="text-13 text-muted-foreground">
                {t(
                  'pages.hotelDetail.listingNotesSource',
                  'From the listing. This is not a safety assessment.',
                )}
              </p>
              <p className="text-sm">
                <GlossaryLinkedText text={hotel.queer_safety_notes} />
              </p>
            </CardContent>
          </Card>
        )}
        {/* Accessibility gets the same prominent, separate block it already gets on
          venues and events. It was missing here only because the columns did not
          exist, so there was nothing to pass. */}
        <AmenityDisplay
          amenities={hotel.amenities}
          accessibility={hotel.accessibility_attributes}
          accessibilityNotes={hotel.accessibility_notes}
        />
        {hasMap && (
          <Card>
            <CardHeader>
              <CardTitle as="h2">{t('pages.hotelDetail.location', 'Location')}</CardTitle>
            </CardHeader>
            <CardContent>
              <EntityMap
                center={[hotel.longitude as number, hotel.latitude as number]}
                zoom={14}
                height={320}
                markers={[
                  {
                    id: hotel.id,
                    lat: hotel.latitude as number,
                    lng: hotel.longitude as number,
                    name: hotel.name,
                    type: 'venues',
                    primary: true,
                    // NO visited state here, and not from oversight.
                    // `PlaceMarkEntity` is venue|event|village|country|city —
                    // `user_place_marks` has no 'hotel', so a hotel cannot
                    // carry a visited mark without widening that CHECK, which
                    // is a migration and its own decision. Same for
                    // OrganizationDetail.
                  },
                  ...nearby,
                ]}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </ScrollReveal>
  );
}

export function HotelSidebar({
  hotel,
  t,
  visibleTags = [],
}: {
  hotel: HotelWithRelations;
  t: (k: string, d?: string) => string;
  /**
   * Glossary-resolved tags, passed in by the page (see useHotelVisibleTags).
   *
   * Resolved OUTSIDE this component on purpose. Calling the query hook in here made a
   * presentational part require a QueryClientProvider, which turned its standalone
   * render test into a provider test — the same mistake as pulling useAuth into a hero.
   * Defaults to [] so the part still renders bare.
   */
  visibleTags?: Array<{ tag: string; name: string }>;
}) {
  const email = contactEmail(hotel.email);
  const hasContact = Boolean(hotel.address || hotel.phone || email);
  const tags = informativeHotelTags(visibleTags);
  const provider = bookingProviderName(liveBookingUrl(hotel));
  const stayFacts = [
    hotel.hotel_type && {
      label: t('pages.hotelDetail.propertyType', 'Property type'),
      value: TYPE_LABELS[hotel.hotel_type] || hotel.hotel_type,
    },
    hotel.price_range && {
      label: t('pages.hotelDetail.priceLevelLabel', 'Price level (indicative)'),
      value: '$'.repeat(hotel.price_range),
    },
    provider && {
      label: t('pages.hotelDetail.bookedThrough', 'Booked through'),
      value: provider,
    },
    hotel.room_count && {
      label: t('pages.hotelDetail.rooms', 'Rooms'),
      value: String(hotel.room_count),
    },
    hotel.max_guests && {
      label: t('pages.hotelDetail.maxGuests', 'Max guests'),
      value: String(hotel.max_guests),
    },
  ].filter(Boolean) as { label: string; value: string }[];
  return (
    <ScrollReveal direction="up">
      <div className="flex flex-col gap-4">
        {stayFacts.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle as="h2">{t('pages.hotelDetail.stayDetails', 'Stay details')}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="m-0 flex flex-col gap-2">
                {stayFacts.map((f) => (
                  <div key={f.label} className="flex justify-between gap-4 text-sm">
                    <dt className="text-muted-foreground">{f.label}</dt>
                    <dd className="m-0 text-end font-medium">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        )}
        {hasContact && (
          <Card>
            <CardHeader>
              <CardTitle as="h2">{t('pages.hotelDetail.contact', 'Contact')}</CardTitle>
            </CardHeader>
            <CardContent>
              {hotel.address && (
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 mt-0.5 shrink-0" />
                  <p className="text-sm">{hotel.address}</p>
                </div>
              )}
              {formatPhoneHref(hotel.phone) && (
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 shrink-0" />
                  <a href={formatPhoneHref(hotel.phone) as string} className="text-sm">
                    {formatPhoneDisplay(hotel.phone)}
                  </a>
                </div>
              )}
              {email && (
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 shrink-0" />
                  <a href={`mailto:${email}`} className="text-sm">
                    {email}
                  </a>
                </div>
              )}
            </CardContent>
          </Card>
        )}
        {tags.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle as="h2">{t('pages.hotelDetail.tags', 'Tags')}</CardTitle>
            </CardHeader>
            <CardContent>
              {/* TagChipRow, not a raw Badge map: Badge is uppercase, so a raw slug
                  published as "LGBTQ-VENUES-NEARBY". Chips carry the glossary display
                  name and link to the term, matching venue pages. */}
              <TagChipRow tags={tags} size="sm" more="expand" />
            </CardContent>
          </Card>
        )}
      </div>
    </ScrollReveal>
  );
}

export function HotelPhotos({ hotel }: { hotel: HotelWithRelations }) {
  const photos = getHotelPhotosToShow(hotel.images);
  if (photos.length === 0) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 mt-4">
      {photos.map((img, i) => (
        <div key={img} className="rounded-element overflow-hidden h-[200px]">
          <img
            src={img}
            alt={`${hotel.name} ${i + 1}`}
            className="w-full h-full object-contain"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        </div>
      ))}
    </div>
  );
}
