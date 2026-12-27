import type { VenueWithRelations } from './VenueDetail.parts';
import type { AddressParts } from '@/lib/addressParts';
import { buildProfileUrl, normalizeHandle, socialSameAs } from '@/lib/social/registry';
import { spotPath } from '@/lib/spotsUrl';
import { descriptionSummary } from '@/lib/descriptionText';

const MAX_DESC = 155;
const PLACE_CATEGORIES = new Set(['park', 'beach', 'monument', 'landmark', 'museum']);

const truncate = (s: string, max: number) =>
  s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;

export interface VenueMeta {
  title: string;
  description: string;
  ogImage: string;
  canonicalPath: string;
}

export function buildVenueMeta(venue: VenueWithRelations): VenueMeta {
  const cityName = venue.cities?.name ?? venue.city ?? null;
  const countryName = venue.countries?.name ?? venue.country ?? null;
  const category = venue.category?.toLowerCase() ?? 'venue';
  const fallbackDesc = `Queer-friendly ${category}${cityName ? ` in ${cityName}` : ''}${
    countryName ? `, ${countryName}` : ''
  }.`;
  const description = truncate(descriptionSummary(venue.description) || fallbackDesc, MAX_DESC);
  const ogImage = venue.images?.[0] ?? '/images/og-image.png';
  const canonicalPath = spotPath('place', venue.slug ?? venue.id);

  return {
    title: cityName ? `${venue.name} — ${cityName}` : venue.name,
    description,
    ogImage,
    canonicalPath,
  };
}

export interface RatingSummary {
  ratingValue: number;
  ratingCount: number;
}

export function buildVenueJsonLd(
  venue: VenueWithRelations,
  rating: RatingSummary,
  /** Street line in the country's order, from src/lib/addressFormat.ts once loaded. */
  formattedStreetLine?: string,
): Record<string, unknown> {
  const cityName = venue.cities?.name ?? venue.city ?? undefined;
  const countryName = venue.countries?.name ?? venue.country ?? undefined;
  const category = venue.category?.toLowerCase() ?? '';
  const isPlace = PLACE_CATEGORIES.has(category);
  const url = `https://queer.guide/venues/${venue.slug ?? venue.id}`;

  const address: Record<string, string> = { '@type': 'PostalAddress' };
  // The street line in the country's own order when the parts are stored and
  // the templates have loaded, else the free text. Keep in step with
  // venueDetail in functions/_lib/detail.ts.
  const streetAddress = formattedStreetLine ?? venue.address?.trim() ?? undefined;
  if (streetAddress) address.streetAddress = streetAddress;
  if (cityName) address.addressLocality = cityName;
  // addressRegion was missing while `state` was empty on 22k venues, so it went
  // unnoticed; now that state is populated it needs to reach search engines too.
  //
  // THERE ARE TWO JSON-LD BUILDERS. This client one only renders when the Pages
  // middleware did NOT inject markup — and the middleware injects on every
  // normal request, so crawlers see `functions/_lib/detail.ts`, not this file.
  // Changing one without the other is invisible until Functions happen to be
  // down (they quota-fail daily on the free tier), which is exactly how this
  // field looked fixed for hours while production still omitted it. Keep the
  // two in sync.
  if (venue.state) address.addressRegion = venue.state;
  if (countryName) address.addressCountry = countryName;
  if (venue.postal_code) address.postalCode = venue.postal_code;

  const sameAs = [...new Set(socialSameAs(venue.social_links))];
  // `venues.instagram` usually holds a full URL, not a handle — see
  // instagramHandle() in VenueDetail.parts.tsx.
  const igHandle = venue.instagram ? normalizeHandle('instagram', venue.instagram) : null;
  if (igHandle && !sameAs.some((u) => /instagram\.com/i.test(u))) {
    sameAs.push(buildProfileUrl('instagram', igHandle));
  }

  const openingHoursSpec = buildOpeningHoursSpec(
    venue.hours && typeof venue.hours === 'object' && !Array.isArray(venue.hours)
      ? (venue.hours as Record<string, unknown>)
      : null,
  );

  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': isPlace ? 'Place' : 'LocalBusiness',
    name: venue.name,
    url,
  };
  const about = descriptionSummary(venue.description);
  if (about) ld.description = about;
  if (venue.images?.length) ld.image = venue.images;
  if (Object.keys(address).length > 1) ld.address = address;
  if (typeof venue.latitude === 'number' && typeof venue.longitude === 'number') {
    ld.geo = {
      '@type': 'GeoCoordinates',
      latitude: venue.latitude,
      longitude: venue.longitude,
    };
  }
  if (venue.phone) ld.telephone = venue.phone;
  if (venue.website) ld.url = venue.website;
  if (venue.price_range) ld.priceRange = '$'.repeat(venue.price_range);
  if (sameAs.length) ld.sameAs = sameAs;
  if (openingHoursSpec.length) ld.openingHoursSpecification = openingHoursSpec;
  if (rating.ratingCount > 0) {
    ld.aggregateRating = {
      '@type': 'AggregateRating',
      worstRating: 0,
      bestRating: 5,
      ratingValue: Number(rating.ratingValue.toFixed(2)),
      ratingCount: rating.ratingCount,
    };
  }
  return ld;
}

const DAY_KEYS: Record<string, string> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

function buildOpeningHoursSpec(hours: Record<string, unknown> | null): unknown[] {
  if (!hours || typeof hours !== 'object') return [];
  const out: unknown[] = [];
  for (const [day, schemaDay] of Object.entries(DAY_KEYS)) {
    const value = hours[day];
    if (typeof value !== 'string' || !value) continue;
    const match = value.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
    if (!match) continue;
    out.push({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: schemaDay,
      opens: match[1],
      closes: match[2],
    });
  }
  return out;
}

/**
 * The address-relevant columns of a venue row, in the shape the formatter in
 * src/lib/addressFormat.ts takes. The city name comes from the linked city
 * when there is one, because `venues.city` is free text.
 */
export function venueAddressParts(venue: VenueWithRelations): AddressParts {
  return {
    street: venue.street,
    houseNumber: venue.house_number,
    addressExtra: venue.address_extra,
    postalCode: venue.postal_code,
    city: venue.cities?.name ?? venue.city,
    state: venue.state,
    countryCode: venue.countries?.code,
    address: venue.address,
  };
}
