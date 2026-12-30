import { Star, MapPin, Phone, Globe, Mail, Navigation2, BedDouble } from '@/components/icons';
import { bookingProviderName } from '@/lib/bookingProvider';
import { Card, CardContent } from '@/components/ui/card';
import { EntitySocialLinks } from '@/components/entity/EntitySocialLinks';
import { buildProfileUrl, normalizeHandle } from '@/lib/social/registry';
import { contactEmail, displayWebsite, hasSocialLinks } from '@/lib/entityContact';
import { ShareMenu } from '@/components/share/ShareMenu';
import { EntityTagGroups } from '@/components/tags/EntityTagGroups';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { FactGrid } from '@/components/transit/FactGrid';
import { languageListLabel } from '@/lib/languageDisplayName';
import { DetailActionBar } from '@/components/transit/DetailActionBar';
import { HoursTable, type HoursRow } from '@/components/transit/HoursTable';
import { BrandMark } from '@/components/marketplace/BrandMark';
import { NestedEntityCard } from '@/components/transit/NestedEntityCard';
import type { ReactNode } from 'react';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { useVenueCoverCredit } from '@/hooks/useVenueCoverCredit';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { venueClosureLabel } from '@/lib/venueClosureLabel';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { isValidTimezone } from '@/utils/timezone';
import { toRegularSlots } from '@/utils/openingHours';
import { TripAction } from '@/components/trips/TripAction';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { ReportButton } from '@/components/moderation/ReportButton';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { Editable } from '@/components/admin/inline/Editable';
import { formatPhoneDisplay, formatPhoneHref } from '@/lib/formatPhone';
import { isPublishableLink, type VenueUrlStatus } from '@/lib/linkPublishable';
import { VenueEvents } from '@/components/venues/VenueEvents';
import { VenueCheckInButton } from '@/components/venues/VenueCheckInButton';
import { VenueSafetySignalDisplay } from '@/components/venues/VenueSafetySignalDisplay';
import { FeaturedInGuides } from '@/components/guides/FeaturedInGuides';
import { AmenityDisplay } from '@/components/venues/AmenityDisplay';
import { EntityMap, type EntityMapMarker } from '@/components/map/EntityMap';
import { NearbyMapLegend } from '@/components/map/NearbyMapLegend';
import { MarkVisitedButton } from '@/components/marks/MarkVisitedButton';
import { buildPlaceChain } from '@/config/breadcrumbs';
import type { TFunction } from 'i18next';
import type { useVenueSocialSignals } from '@/hooks/useVenueSocialSignals';
import type { Database } from '@/integrations/supabase/types';
import { fetchVenueWithReviews } from '@/hooks/usePageFetchers';
import { useTranslation } from 'react-i18next';
import { GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';
import { localizedField, type I18nMap } from '@/lib/localizeContent';
import { MachineTranslatedText } from '@/components/content/MachineTranslatedText';
import { useVisitedPlaceLookup } from '@/hooks/useVisitedPlaceLookup';
import { useSharedMobilityValue } from '@/components/venues/SharedMobilityValue';
import { freeTextAddressLines, hasStructuredAddress } from '@/lib/addressParts';
import { useAddressFormatter } from '@/hooks/useAddressFormatter';
import { venueAddressParts } from './VenueDetail.meta';
import { DescriptionText } from '@/components/content/DescriptionText';

type Venue = Database['public']['Tables']['venues']['Row'];
export type VenueReview = Database['public']['Tables']['venue_reviews']['Row'] & {
  profiles: { display_name: string; avatar_url: string | null } | null;
};

export type VenueWithRelations = Venue & {
  quality_tier?: 'suppressed' | 'listed' | 'guide_ready' | 'verified';
  public_quality_score?: number;
  quality_scored_at?: string | null;
  catalog_promotable?: boolean;
  catalog_indexable?: boolean;
  quality_enforcement_enabled?: boolean;
  social_links?: Record<string, string> | null;
  cities?: {
    id: string;
    slug?: string;
    name: string;
    region_code?: string | null;
    timezone?: string | null;
  } | null;
  countries?: {
    id: string;
    slug?: string;
    name: string;
    /** ISO 3166-1 alpha-2; picks the country's address layout. */
    code?: string | null;
    equality_score: number | null;
    lgbti_criminalization: Record<string, unknown> | null;
  } | null;
  // Set when the venue is the physical presence of a brand that also publishes
  // and/or sells online. Added with the organizations spine (joined below).
  organization_id?: string | null;
  organizations?: {
    slug: string;
    name: string;
    roles: string[];
    website?: string | null;
    email?: string | null;
    phone?: string | null;
    social?: Record<string, string> | null;
    /** PostgREST embedded count of the organisation's venues (RLS-visible). */
    venues?: { count: number }[] | null;
  } | null;
};

export type SocialSignals = ReturnType<typeof useVenueSocialSignals>['data'];

// Geo embeds are BARE (no :city_id column hints): after the P2 FK re-point they
// resolve via PostgREST computed relationships, which column hints bypass.
export const VENUE_SELECT_FIELDS =
  '*, cities(id, slug, name, region_code, timezone), countries(id, slug, name, code, equality_score, lgbti_criminalization), organizations:organization_id(slug, name, roles, website, email, phone, social, venues!venues_organization_id_fkey(count))';

export interface FetchVenueResult {
  venue: VenueWithRelations | null;
  reviews: VenueReview[];
  redirectTo?: string;
  notFound?: boolean;
}

export async function fetchVenue(slug: string): Promise<FetchVenueResult> {
  return fetchVenueWithReviews<VenueWithRelations, VenueReview>(slug, VENUE_SELECT_FIELDS);
}

export function getPriceRange(range: number | null) {
  if (!range) return '';
  return '$'.repeat(range);
}

/**
 * Build the breadcrumb trail for a venue detail page.
 *
 * Only the joined `venue.cities.name` / `venue.countries.name` are used
 * for labels. The raw `venue.city` / `venue.country` text columns
 * contain a mix of full names and ISO codes (defect D5) — omit the
 * segment when the FK record is absent rather than render "CH".
 */
export function buildVenueBreadcrumbs(
  venue: VenueWithRelations | null,
  t: TFunction,
): Array<{ label: string; href?: string }> | undefined {
  if (!venue) return undefined;
  return [
    { label: t('breadcrumb.venues', 'Venues'), href: '/venues' },
    ...buildPlaceChain({
      countryName: venue.countries?.name ?? null,
      countrySlug: venue.countries?.slug || venue.countries?.id || null,
      cityName: venue.cities?.name ?? null,
      citySlug: venue.cities?.slug || venue.cities?.id || null,
    }).map((c) => ({ label: c.label as string, href: c.href })),
    { label: venue.name },
  ];
}

// Moved to `@/lib/entityContact` so the organisation page shares one guard;
// re-exported because the venue descriptor and tests import it from here.
export { hasSocialLinks } from '@/lib/entityContact';

/**
 * The bare Instagram handle behind `venues.instagram`, or null.
 *
 * The column is NOT a handle in practice: `sync_venue_instagram_from_social`
 * copies `social_links.instagram` into it verbatim, and that is a URL. Measured
 * 2026-10-04, all 110 non-empty values were full URLs, so the page linked
 * `https://instagram.com/https://www.instagram.com/x` and printed "@https://…".
 * `normalizeHandle` accepts a URL, an "@handle" or a bare handle.
 */
export function instagramHandle(raw: string | null | undefined): string | null {
  return normalizeHandle('instagram', raw ?? '');
}

// venue.tags is uncontrolled scraper data — some rows carry 40+ noisy terms.
// Cap the visible chips so the tag row never becomes a wall.

const HOURS_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const HOURS_DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const fmtTime = (t: string): string => {
  // "0900" → "09:00"; "+0100" (next-day overflow) → "01:00 (next day)"
  const m = t.match(/^([+-]?)(\d{2})(\d{2})$/);
  if (!m) return t;
  const next = m[1] === '+' ? ' (next day)' : '';
  return `${m[2]}:${m[3]}${next}`;
};

// Per-day hours can be a free-text string ("9am-5pm"), an object
// ({open: "0900", close: "1700"} from Google Places), or absent.
// Returns the rendered label or null when the day has no usable data.
function renderHoursRow(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed.toLowerCase() === 'closed') return null;
    return trimmed;
  }
  if (typeof value === 'object') {
    const obj = value as { open?: unknown; close?: unknown };
    const open = typeof obj.open === 'string' ? obj.open : null;
    const close = typeof obj.close === 'string' ? obj.close : null;
    if (!open || !close) return null;
    return `${fmtTime(open)}–${fmtTime(close)}`;
  }
  return null;
}

// The actual stored shape from the scraper is
// `{display, regular: [{day:1..7, open, close}], popular, open_now}`.
// `display` is the human-readable string and is the right thing to
// surface when present.
// `weekly` and day-key rows are converted to `regular` by `toRegularSlots`,
// so the table and "open now" read one shape whatever the source stored.
type HoursPeriod = { day: number; open: string; close: string };
function asHoursShape(
  hours: unknown,
): { display?: string; regular?: HoursPeriod[]; open_now?: boolean } | null {
  const regular = toRegularSlots(hours);
  if (!hours || typeof hours !== 'object') {
    return regular ? { regular } : null;
  }
  const shape = hours as { display?: string; regular?: HoursPeriod[]; open_now?: boolean };
  return regular ? { ...shape, regular } : shape;
}

// Google-sourced `regular` arrays split an overnight shift at midnight: a bar
// open Tue 22:00–04:00 arrives as {day:2, 2200, +0000} plus {day:3, 0000, 0400}.
// Rendered verbatim that reads "Wed 00:00–04:00, 22:00–00:00 (next day)", which
// misattributes Tuesday night to Wednesday. Rejoin each pair into one window
// on the day the shift STARTS; the after-midnight half is dropped from the
// following day. Only an exact midnight seam is joined, so a real early-morning
// opening (e.g. 00:30) is never swallowed.
const endsAtMidnight = (close: unknown) =>
  close === '+0000' || close === '2400' || close === '+2400';
const isoDay = (day: number) => (day >= 1 && day <= 7 ? day : ((day + 6) % 7) + 1);

function mergeMidnightSplits(regular: HoursPeriod[]): HoursPeriod[] {
  const periods = regular.map((p) => ({ ...p, day: isoDay(p.day) }));
  // Pass 1: pair every midnight-ending window with the next day's 00:00 one.
  const partnerOf = new Map<number, number>();
  const consumed = new Set<number>();
  periods.forEach((p, i) => {
    if (!endsAtMidnight(p.close)) return;
    const nextDay = (p.day % 7) + 1;
    const j = periods.findIndex(
      (q, k) =>
        k !== i &&
        !consumed.has(k) &&
        q.day === nextDay &&
        q.open === '0000' &&
        // A 24h day (00:00–+0000) is its own window, not a continuation.
        !endsAtMidnight(q.close),
    );
    if (j === -1) return;
    partnerOf.set(i, j);
    consumed.add(j);
  });
  // Pass 2: emit merged windows; drop the after-midnight halves.
  return periods.flatMap((p, i) => {
    if (consumed.has(i)) return [];
    const j = partnerOf.get(i);
    return j === undefined ? [p] : [{ day: p.day, open: p.open, close: periods[j].close }];
  });
}

// Collapse the `regular` array into a record keyed by day-name. Multiple
// open windows per day (e.g. lunch + dinner) are joined with ", ".
function regularToDayMap(regular: HoursPeriod[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of mergeMidnightSplits(regular)) {
    // day 1..7 = Mon..Sun (ISO). Some sources use 0..6 = Sun..Sat;
    // accept both gracefully.
    const idx = p.day >= 1 && p.day <= 7 ? p.day - 1 : (p.day + 6) % 7;
    const dayName = HOURS_DAYS[idx];
    if (!dayName) continue;
    const span = renderHoursRow(p);
    if (!span) continue;
    out[dayName] = out[dayName] ? `${out[dayName]}, ${span}` : span;
  }
  return out;
}

/**
 * Consecutive days with the same hours share one row: "Mon–Fri 15:00–03:00"
 * instead of five identical rows. Only CONSECUTIVE days merge, so the order
 * of the week stays readable ("Mon–Thu", "Fri–Sat", "Sun").
 *
 * If a today-row highlight is ever added (`HoursTable`'s `todayIndex`), it
 * must index the GROUPED rows, not the seven days.
 */
export function groupHoursRows(rows: HoursRow[]): HoursRow[] {
  const out: Array<HoursRow & { last: string }> = [];
  for (const r of rows) {
    const prev = out[out.length - 1];
    if (prev && prev.open === r.open) {
      prev.last = r.day;
      continue;
    }
    out.push({ ...r, last: r.day });
  }
  return out.map(({ last, ...r }) => ({ ...r, day: last === r.day ? r.day : `${r.day}–${last}` }));
}

export function hasUsableHours(hours: unknown): boolean {
  const shape = asHoursShape(hours);
  if (!shape) return false;
  if (typeof shape.display === 'string' && shape.display.trim()) return true;
  if (Array.isArray(shape.regular) && shape.regular.length > 0) {
    return Object.keys(regularToDayMap(shape.regular)).length > 0;
  }
  // Legacy {monday: {open,close} | string} shape.
  const rec = hours as Record<string, unknown>;
  return HOURS_DAYS.some((day) => renderHoursRow(rec[day]) !== null);
}

/** Minutes since midnight for "0900" / "+0100" (next day → +1440); null if unparseable. */
function hhmmToMinutes(t: string): number | null {
  const m = t.match(/^([+-]?)(\d{2})(\d{2})$/);
  if (!m) return null;
  return (m[1] === '+' ? 1440 : 0) + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * The venue's own weekday (0 = Mon) and minute of day, or null when its
 * timezone is unknown. A reader's clock is never used: a bar in Auckland is
 * already on tomorrow, and highlighting the reader's weekday asserts a fact
 * about a place in another timezone.
 */
export function venueLocalNow(
  timezone: string | null | undefined,
  now: Date = new Date(),
): { dayIndex: number; minutes: number } | null {
  if (!timezone || !isValidTimezone(timezone)) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const dayIndex = HOURS_DAY_NAMES.indexOf(get('weekday'));
  if (dayIndex < 0) return null;
  return { dayIndex, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** Open right now, from structured `regular` periods only; null when unknown. */
export function isOpenNow(
  regular: HoursPeriod[],
  local: { dayIndex: number; minutes: number },
): boolean | null {
  const today = local.dayIndex + 1; // ISO day
  const yesterday = today === 1 ? 7 : today - 1;
  let parsed = false;
  for (const p of mergeMidnightSplits(regular)) {
    const open = hhmmToMinutes(p.open);
    let close = hhmmToMinutes(p.close);
    if (open === null || close === null) continue;
    parsed = true;
    if (close <= open) close += 1440;
    if (p.day === today && local.minutes >= open && local.minutes < close) return true;
    if (p.day === yesterday && close > 1440 && local.minutes < close - 1440) return true;
  }
  return parsed ? false : null;
}

/** Index of the grouped row that contains `dayIndex` (rows grouped by `groupHoursRows`). */
function groupedRowIndex(opens: string[], dayIndex: number): number {
  let group = 0;
  for (let i = 1; i <= dayIndex; i++) if (opens[i] !== opens[i - 1]) group++;
  return group;
}

// `unknown`, matching `hasUsableHours` above: the column is free-form jsonb
// (`Json` in the generated types), and `asHoursShape` is the narrowing step.
// Typing the parameter tighter only pushed a cast to each call site.
export function formatHours(hours: unknown, timezone?: string | null, now?: Date) {
  const shape = asHoursShape(hours);
  if (!shape) return <p className="text-sm text-muted-foreground">Hours not available</p>;

  // Structured hours win over the scraper's `display` string: the table puts
  // one day per line, and `display` is not reliable — for Eagle NYC it listed
  // Wed–Sun as 00:00–04:00 only, dropping the 22:00 opening `regular` carries.
  const dayMap: Record<string, string> = Array.isArray(shape.regular)
    ? regularToDayMap(shape.regular)
    : HOURS_DAYS.reduce<Record<string, string>>((acc, day) => {
        const label = renderHoursRow((hours as Record<string, unknown>)[day]);
        if (label) acc[day] = label;
        return acc;
      }, {});

  if (Object.keys(dayMap).length > 0) {
    const opens = HOURS_DAYS.map((day) => dayMap[day] ?? 'Closed');
    const rows = groupHoursRows(
      HOURS_DAYS.map((_, index) => ({ day: HOURS_DAY_NAMES[index], open: opens[index] })),
    );
    // Today is the VENUE's local day (see `venueLocalNow`); no timezone, no highlight.
    const local = venueLocalNow(timezone, now);
    const todayIndex = local ? groupedRowIndex(opens, local.dayIndex) : undefined;
    const openNow = local && Array.isArray(shape.regular) ? isOpenNow(shape.regular, local) : null;
    return (
      <div className="flex max-w-reading flex-col gap-2">
        {openNow !== null && (
          <p className="text-15 font-bold" data-testid="venue-open-now">
            {openNow ? 'Open now' : 'Closed now'}
          </p>
        )}
        <HoursTable
          rows={rows.map((r, i) => (i === todayIndex ? { ...r, note: 'Today' } : r))}
          todayIndex={todayIndex}
        />
      </div>
    );
  }

  if (typeof shape.display === 'string' && shape.display.trim()) {
    const displayRows = displayToRows(shape.display);
    if (displayRows) return <HoursTable rows={displayRows} className="max-w-reading" />;
    return (
      <p className="text-sm text-muted-foreground" style={{ lineHeight: 1.6 }}>
        {shape.display}
      </p>
    );
  }

  return <p className="text-sm text-muted-foreground">Hours not available</p>;
}

// "Mon 12:00 AM-4:00 AM; Wed-Sun 10 PM-4 AM" → one table row per segment.
// Only split when EVERY segment opens with a day or day span, so free text
// such as Spartacus's "22-4, Sun 16-4h" stays a paragraph rather than being
// cut into rows with nonsense day labels.
const DISPLAY_SEGMENT =
  /^((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?(?:\s*[-–]\s*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?)?)\s+(.+)$/i;
function displayToRows(display: string): HoursRow[] | null {
  const segments = display
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) return null;
  const rows: HoursRow[] = [];
  for (const seg of segments) {
    const m = seg.match(DISPLAY_SEGMENT);
    if (!m) return null;
    rows.push({ day: m[1], open: m[2] });
  }
  return rows;
}

/* ───────────────────────────── Hero ───────────────────────────── */

/**
 * The masthead action row (spine S5), lifted out of the photo hero.
 *
 * `VenueHero` used to own the masthead, the cover photo, the safety banner, a
 * bespoke `FactCell` bar that duplicated `FactGrid`, and this row. The single
 * takes the first from `DetailMasthead`, the second from `PhotoInset`, the
 * third from the body, and the fourth is deleted — one fact strip per page.
 */
export function VenueActions({
  venue,
  t,
}: {
  venue: VenueWithRelations;
  /** Kept for call-site compatibility; sharing is owned by `ShareMenu`. */
  onShare?: () => void;
  t: TFunction;
}) {
  const isClosed = venueClosureLabel(venue) !== null;
  const hasCoords = typeof venue.latitude === 'number' && typeof venue.longitude === 'number';
  const siteHref =
    venue.website && isPublishableLink(venue.url_status as VenueUrlStatus) ? venue.website : null;
  // ONE primary verb. A counselling or community service is contacted first,
  // not turned up at, so it leads with its contact route; Directions stays in
  // "Location & contact". Anything else: how to get there, else the website.
  const contact = isServiceVenue(venue) ? venueContactAction(venue) : null;
  const primary = isClosed ? null : contact ? (
    <Button asChild>
      <a
        href={contact.href}
        {...(contact.kind === 'website'
          ? { target: '_blank', rel: 'noopener noreferrer nofollow' }
          : {})}
      >
        {contact.kind === 'phone' ? (
          <Phone size={16} className="mr-2" aria-hidden="true" />
        ) : contact.kind === 'email' ? (
          <Mail size={16} className="mr-2" aria-hidden="true" />
        ) : (
          <Globe size={16} className="mr-2" aria-hidden="true" />
        )}
        {contact.kind === 'phone'
          ? t('venues.detail.contactCall', 'Call')
          : contact.kind === 'email'
            ? t('venues.detail.contactEmail', 'Email')
            : t('venues.detail.contactWebsite', 'Contact via website')}
      </a>
    </Button>
  ) : hasCoords ? (
    <Button asChild>
      <a href={directionsHref(venue)} target="_blank" rel="noopener noreferrer">
        <Navigation2 size={16} className="mr-2" aria-hidden="true" />
        {t('venues.detail.directions', 'Directions')}
      </a>
    </Button>
  ) : siteHref ? (
    <Button asChild>
      <a href={siteHref} target="_blank" rel="noopener noreferrer nofollow">
        <Globe size={16} className="mr-2" aria-hidden="true" />
        {t('common.website', 'Website')}
      </a>
    </Button>
  ) : null;

  return (
    <DetailActionBar
      primary={primary}
      save={<FavoriteButton itemId={venue.id} type="venue" size="tap" />}
      share={
        <ShareMenu
          url={
            typeof window !== 'undefined'
              ? window.location.href
              : `https://queer.guide/venues/${venue.slug ?? venue.id}`
          }
          title={venue.name}
          label={t('pages.venueDetail.share', 'Share')}
          variant="ghost"
          size="default"
          entity={{
            entity_table: 'venues',
            entity_id: venue.id,
            title: venue.name,
            subtitle:
              [venue.cities?.name, venue.countries?.name].filter(Boolean).join(', ') || null,
            image_url: venue.images?.[0] ?? venue.logo_url ?? null,
            path: `/venues/${venue.slug ?? venue.id}`,
            gated: Boolean(venue.safety_gated),
          }}
        />
      }
      more={[
        !isClosed && (
          <TripAction
            key="trip"
            intent={{
              kind: 'add_entity',
              entity: {
                type: 'venue',
                id: venue.id,
                name: venue.name,
                latitude: venue.latitude,
                longitude: venue.longitude,
                city_id: venue.city_id,
                country_id: venue.country_id,
                address: venue.address,
                category: venue.category,
              },
            }}
            source="venue-detail"
          />
        ),
        !isClosed && (
          <VenueCheckInButton
            key="checkin"
            compact
            venueId={venue.id}
            venueName={venue.name}
            venueLatitude={venue.latitude}
            venueLongitude={venue.longitude}
          />
        ),
        <MarkVisitedButton key="visited" entityType="venue" entityId={venue.id} kind="visited" />,
        <ReportButton
          key="report"
          showLabel
          contentType="venues"
          contentId={venue.id}
          contentName={venue.name}
        />,
      ]}
      admin={
        <AdminEditButton
          contentType="venues"
          contentId={venue.id}
          contentName={venue.name}
          currentData={venue as Record<string, unknown>}
          onSaved={() => window.location.reload()}
          exportable
        />
      }
    />
  );
}

/**
 * A venue whose visit starts with contact rather than arrival: run by a
 * support or advocacy organisation, or a community centre. Measured: of the
 * venues under a `support` organisation, 289 are `community_center` and 156
 * `other`; bars and clubs are a handful. Hours are not listed on either
 * reviewed example, so "turn up" is not something the page can promise.
 */
export function isServiceVenue(
  venue: Pick<VenueWithRelations, 'category' | 'organizations'>,
): boolean {
  const roles = venue.organizations?.roles ?? [];
  return (
    roles.includes('support') || roles.includes('advocacy') || venue.category === 'community_center'
  );
}

export type VenueContactAction = { kind: 'phone' | 'email' | 'website'; href: string };

/** The most direct verified contact route: phone, then email, then a live website. */
export function venueContactAction(
  venue: Pick<VenueWithRelations, 'phone' | 'email' | 'website' | 'url_status'>,
): VenueContactAction | null {
  const tel = formatPhoneHref(venue.phone);
  if (tel) return { kind: 'phone', href: tel };
  const email = contactEmail(venue.email);
  if (email) return { kind: 'email', href: `mailto:${email}` };
  if (venue.website && isPublishableLink(venue.url_status as VenueUrlStatus)) {
    return { kind: 'website', href: venue.website };
  }
  return null;
}

/** Open right now in the venue's own timezone; null when it cannot be known. */
export function venueOpenNow(
  hours: unknown,
  timezone: string | null | undefined,
  now: Date = new Date(),
): boolean | null {
  const shape = asHoursShape(hours);
  if (!shape || !Array.isArray(shape.regular)) return null;
  const local = venueLocalNow(timezone, now);
  return local ? isOpenNow(shape.regular, local) : null;
}

/**
 * The visit decision beside the action: open now, the price level, and the
 * one essential unknown for a service (hours not listed). Nothing is inferred;
 * an empty summary renders nothing. Rendered in `single.summary`.
 */
export function VenueVisitSummary({ venue }: { venue: VenueWithRelations }) {
  const { t } = useTranslation();
  if (venueClosureLabel(venue) !== null) return null;
  const hasHours = hasUsableHours(venue.hours);
  const openNow = hasHours
    ? venueOpenNow(venue.hours, venue.timezone ?? venue.cities?.timezone)
    : null;
  const price = getPriceRange(venue.price_range ?? null);
  const lines: ReactNode[] = [];
  if (hasHours) {
    lines.push(
      <a key="hours" href="#hours" className="font-bold">
        {openNow === true
          ? t('venues.detail.summary.openNow', 'Open now')
          : openNow === false
            ? t('venues.detail.summary.closedNow', 'Closed now')
            : t('venues.detail.summary.hoursListed', 'Opening hours listed below')}
      </a>,
    );
  } else if (isServiceVenue(venue)) {
    lines.push(
      <span key="hours">
        {t(
          'venues.detail.summary.hoursUnknown',
          'Opening hours are not listed. Contact them before you visit.',
        )}
      </span>,
    );
  }
  if (price) {
    lines.push(
      <span key="price">
        {t('venues.detail.summary.price', 'Price level: {{price}}', { price })}
      </span>,
    );
  }
  if (lines.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-15" data-testid="venue-visit-summary">
      {lines.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

export function directionsHref(venue: Pick<VenueWithRelations, 'latitude' | 'longitude'>) {
  return `https://www.google.com/maps/dir/?api=1&destination=${venue.latitude},${venue.longitude}`;
}

export function VenueCover({ venue }: { venue: VenueWithRelations }) {
  const photo = venue.images?.find(isValidImageUrl);
  const { data: cover } = useVenueCoverCredit(photo ? venue.id : null);
  // Credit only the photo it belongs to.
  const credit = cover && cover.url === photo ? cover : null;
  if (!photo) return null;
  return (
    <figure className="m-0 min-w-0 overflow-hidden rounded-panel">
      <Image
        src={photo}
        alt={venue.name}
        aspect="card"
        rounded="none"
        priority
        fallbackEntityType="venue"
        fallbackKey={venue.id}
        fallbackArtwork={
          venue.logo_url ? (
            <div className="flex h-full items-center justify-center">
              <BrandMark
                name={venue.name}
                logoUrl={venue.logo_url}
                onInk={Boolean(venue.logo_on_ink)}
                className="size-24"
              />
            </div>
          ) : undefined
        }
        sizes="(min-width: 1024px) 46vw, (min-width: 768px) 45vw, 92vw"
      />
      {credit && (
        <figcaption className="bg-card p-4">
          <ImageCredit
            attribution={credit.attribution}
            license={credit.license}
            source={credit.source}
          />
        </figcaption>
      )}
    </figure>
  );
}

/** The story and visit links share the opening with real venue imagery. */
export function VenueBodyLead({
  venue,
  hasLocation,
  hasHours,
  nextEvent,
  showMedia = true,
  children,
}: {
  venue: VenueWithRelations;
  hasLocation?: boolean;
  hasHours?: boolean;
  nextEvent?: Database['public']['Tables']['events']['Row'];
  children?: ReactNode;
  showMedia?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const photo = venue.images?.find(isValidImageUrl);
  if (!photo && !venue.logo_url && !hasLocation && !hasHours && !nextEvent && !children)
    return null;

  const eventDate = nextEvent
    ? new Intl.DateTimeFormat(i18n?.language, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone:
          nextEvent.timezone && isValidTimezone(nextEvent.timezone)
            ? nextEvent.timezone
            : undefined,
      }).format(new Date(nextEvent.start_date))
    : null;

  return (
    <div
      className={
        showMedia && photo ? 'grid min-w-0 gap-8 md:grid-cols-2 md:items-start' : 'min-w-0'
      }
    >
      <div className="min-w-0 space-y-4">
        {!photo && venue.logo_url && (
          <BrandMark
            name={venue.name}
            logoUrl={venue.logo_url}
            onInk={Boolean(venue.logo_on_ink)}
            className="h-24 w-24 rounded-container"
            monogramClassName="font-display text-headline"
            padding="p-2.5"
          />
        )}
        {children}
        {nextEvent && (
          <LocalizedLink
            to={`/events/${nextEvent.slug || nextEvent.id}`}
            className="group block rounded-element bg-card px-4 py-2 no-underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="block text-13 text-muted-foreground">
              {t('venues.detail.nextEvent', 'Next event')} ·{' '}
              <time dateTime={nextEvent.start_date}>{eventDate}</time>
            </span>
            <span className="block break-words font-bold group-hover:underline">
              {localizedField(nextEvent.title, nextEvent.title_i18n as I18nMap, i18n?.language)}
            </span>
          </LocalizedLink>
        )}
      </div>
      {showMedia && photo && <VenueCover venue={venue} />}
    </div>
  );
}

/* ──────────────────────────── Body blocks ─────────────────────── */

/**
 * The venue single's body, as named blocks rather than one `overview` blob.
 *
 * It was a single 200-line `VenueOverview` inside a one-section descriptor, so
 * the route rail had exactly one station and nothing to navigate. Each block is
 * now its own section, and `singleSections` drops the ones with no data — which
 * on this corpus is most of them for most venues: amenities are set on 8.9% of
 * the 23,335 live rows and `accessibility_attributes` on **6 of them**.
 */
/**
 * Identity only — City / Category / Price. Address, phone and website are NOT here.
 *
 * They used to be, and `VenueLocationContact` below carries the same three (website
 * a third time, as a masthead action button — since removed), so a venue page stated its address,
 * phone and homepage twice. Reported three separate ways on /venues/alphabet-city-beer-co:
 * "further down the page the address, phone and homepage are shown again", "the address
 * field shows the city, which is also in the field next to it", "the homepage link is
 * shown twice". `VenueLocationContact`'s own docblock already claims to be the contact
 * block, so it becomes the sole owner rather than a second one.
 *
 * The city-inside-the-address complaint falls out with the deletion rather than needing
 * a parser: `venues.address` legitimately contains the city on 8,648 of 26,710 rows
 * (32%) — a full postal address SHOULD contain its city. It only read as a duplicate
 * because a separate City fact sat next to it. Stripping the city out of the stored
 * address would be the wrong fix; it's correct data in the wrong company.
 *
 * Removing Phone also fixes a fourth report ("where other locations have a Price field,
 * this one shows the phone number", /venues/b-bar): FactGrid drops empty facts, so on a
 * venue with no price_range the Phone fact simply slid up into the Price slot. Nothing
 * was mis-mapped — the grid was re-flowing.
 */
export function VenueFacts({ venue, t }: { venue: VenueWithRelations; t: TFunction }) {
  // City and category are NOT repeated here: the eyebrow directly above already
  // reads "Community · Zürich". Price moved to `VenueVisitSummary` beside the
  // action, and the live bike count moved below the contact lines in
  // "Location & contact": it is a transport extra, not a visiting fact. What is
  // left is the country for the ~3,149 venues with no city row, where the
  // eyebrow has no place to name.
  // Audience and languages are editor-entered and NULL by default; FactGrid
  // drops empty facts, so the strip renders nothing when none is filled.
  const { i18n } = useTranslation();
  const audience = venue.audience?.length
    ? venue.audience.map((a) => venueAudienceLabel(a, t)).join(', ')
    : null;
  return (
    <FactGrid
      variant="strip"
      className="sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]"
      facts={[
        {
          label: t('venues.detail.country', 'Country'),
          value: venue.cities?.name ? null : venue.countries?.name,
        },
        { label: t('venues.detail.audience', 'For'), value: audience },
        {
          label: t('venues.detail.languages', 'Languages'),
          value: languageListLabel(venue.languages, i18n.language || 'en'),
        },
      ]}
    />
  );
}

/** Labels for the `venues_audience_known` CHECK vocabulary. */
export function venueAudienceLabel(value: string, t: TFunction): string {
  switch (value) {
    case 'women':
      return t('venues.audience.women', 'Women');
    case 'men':
      return t('venues.audience.men', 'Men');
    case 'trans':
      return t('venues.audience.trans', 'Trans people');
    case 'nonbinary':
      return t('venues.audience.nonbinary', 'Nonbinary people');
    case 'queer_youth':
      return t('venues.audience.queerYouth', 'Queer youth');
    case 'seniors':
      return t('venues.audience.seniors', 'Seniors');
    case 'bipoc':
      return t('venues.audience.bipoc', 'BIPOC');
    case 'everyone':
      return t('venues.audience.everyone', 'Everyone');
    default:
      return value;
  }
}

/** Live shared bikes/scooters near the venue, for the location card. */
function VenueSharedMobility({ venue }: { venue: VenueWithRelations }) {
  const { t } = useTranslation();
  const value = useSharedMobilityValue(venue.latitude, venue.longitude);
  if (!value) return null;
  return (
    <div className="flex flex-col gap-0.5 text-15">
      <span className="text-13 text-muted-foreground">
        {t('venues.detail.sharedMobility', 'Bikes & e-scooters now')}
      </span>
      {value}
    </div>
  );
}

export function VenueAbout({
  venue,
  onContentUpdated,
}: {
  venue: VenueWithRelations;
  onContentUpdated?: () => void;
}) {
  if (!venue.description) return null;
  // `<Editable>` renders its CHILDREN as the display value and uses `value`
  // ONLY to seed the editor. So the translation goes in the children and
  // `value` stays on the base column: a reader sees their locale, an admin
  // still edits the English source of record. Localizing `value` instead
  // would have an admin silently overwrite English with a translation.
  return (
    <MachineTranslatedText
      entityType="venues"
      entityId={venue.id}
      original={venue.description}
      i18n={(venue as { description_i18n?: unknown }).description_i18n as I18nMap}
    >
      {(display) => (
        <Editable
          contentType="venues"
          recordId={venue.id}
          field="description"
          value={venue.description}
          onSaved={onContentUpdated}
          fieldOverride={{ type: 'textarea' }}
          as="div"
        >
          <DescriptionText text={display} className="max-w-reading text-body-lg leading-relaxed">
            {(text) => <GlossaryLinkedText text={text} />}
          </DescriptionText>
        </Editable>
      )}
    </MachineTranslatedText>
  );
}

/** Spec module 08 — leads with the ORGANISATION's bullet, not the venue's. */
const hasText = (v: string | null | undefined) => Boolean(v && v.trim());
const hasLinks = (v: Record<string, string> | null | undefined) =>
  Boolean(v && Object.values(v).some(hasText));

/**
 * Whether the organisation page tells a visitor anything this venue page does
 * not. Most organisations are the identity the spine minted for exactly one
 * venue (roles `{venue}`, one location, the same website), and linking to that
 * page only sends the reader to a sparse copy that links straight back here.
 * Cross when it adds something: another role (publisher, seller, support…),
 * other locations, or a contact route the venue lacks. A missing count (old
 * cache, embed failure) counts as "adds", so the link fails open.
 */
export function venueOrgAddsInfo(
  venue: Pick<VenueWithRelations, 'organizations' | 'website' | 'email' | 'phone' | 'social_links'>,
): boolean {
  const org = venue.organizations;
  if (!org) return false;
  if ((org.roles ?? []).some((r) => r !== 'venue')) return true;
  const count = org.venues?.[0]?.count;
  if (typeof count !== 'number' || count > 1) return true;
  if (hasText(org.website) && !hasText(venue.website)) return true;
  if (hasText(org.email) && !hasText(venue.email)) return true;
  if (hasText(org.phone) && !hasText(venue.phone)) return true;
  if (hasLinks(org.social) && !hasLinks(venue.social_links)) return true;
  return false;
}

export function VenueRunBy({ venue, t }: { venue: VenueWithRelations; t: TFunction }) {
  if (!venue.organizations || !venueOrgAddsInfo(venue)) return null;
  return (
    <NestedEntityCard
      type="organization"
      eyebrow={t('venues.detail.business', 'Business')}
      name={venue.organizations.name}
      description={[
        venue.organizations.roles?.includes('publisher')
          ? t('venues.detail.alsoPublishes', 'Also publishes news')
          : null,
        venue.organizations.roles?.includes('seller')
          ? t('venues.detail.alsoSells', 'Also sells online')
          : null,
      ]
        .filter(Boolean)
        .join(' · ')}
      href={`/organizations/${venue.organizations.slug}`}
    />
  );
}

/** Spec module 04. Renders for ~6 venues; see the note on `VenueFacts`. */
export function VenueAmenities({ venue }: { venue: VenueWithRelations }) {
  const has =
    (venue.amenities?.length ?? 0) > 0 ||
    (venue.accessibility_attributes?.length ?? 0) > 0 ||
    Boolean(venue.accessibility_notes);
  if (!has) return null;
  return (
    <AmenityDisplay
      amenities={venue.amenities}
      accessibility={venue.accessibility_attributes}
      accessibilityNotes={venue.accessibility_notes}
    />
  );
}

export function VenueWhatsOn({
  venue,
  venueEvents,
}: {
  venue: VenueWithRelations;
  venueEvents: unknown[];
}) {
  if (venueEvents.length === 0) return null;
  return (
    <VenueEvents
      venueId={venue.id}
      venueName={venue.name}
      events={venueEvents as Parameters<typeof VenueEvents>[0]['events']}
    />
  );
}

export function VenuePhotos({
  venue,
  onContentUpdated,
}: {
  venue: VenueWithRelations;
  onContentUpdated?: () => void;
}) {
  if (!venue.images?.length) return null;
  return (
    <Editable
      contentType="venues"
      recordId={venue.id}
      field="images"
      value={venue.images}
      onSaved={onContentUpdated}
      as="div"
    >
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {venue.images.map((imageUrl, index) => (
          <button
            type="button"
            key={imageUrl}
            className="group block aspect-square w-full overflow-hidden bg-muted p-0"
            onClick={() => window.open(imageUrl, '_blank')}
            aria-label={`Open ${venue.name} photo ${index + 1} in a new tab`}
          >
            <img
              src={imageUrl}
              alt={`${venue.name} ${index + 1}`}
              role="presentation"
              referrerPolicy="no-referrer"
              className="h-full w-full cursor-pointer object-contain"
              onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
                (e.target as HTMLImageElement).src = '/placeholder.svg';
              }}
            />
          </button>
        ))}
      </div>
    </Editable>
  );
}

/** Guides this venue appears in. Self-hides; kept out of `sections`. */
export function VenueGuides({ venue }: { venue: VenueWithRelations }) {
  return <FeaturedInGuides entityType="venue" entityId={venue.id} />;
}

/**
 * Visitor-reported signals. `bare` — the `SingleSection` around this already
 * renders "Visitor signals" as its h2, so the component's own card title was
 * the same words a second time.
 */
export function VenueSignals({ venue }: { venue: VenueWithRelations }) {
  return <VenueSafetySignalDisplay venueId={venue.id} bare />;
}

export function VenueTags({
  venue,
  onContentUpdated,
}: {
  venue: VenueWithRelations;
  onContentUpdated?: () => void;
}) {
  if (!venue.tags?.length) return null;
  return (
    <Editable
      contentType="venues"
      recordId={venue.id}
      field="tags"
      value={venue.tags}
      onSaved={onContentUpdated}
      as="div"
    >
      <EntityTagGroups type="venue" id={venue.id} fallbackTags={venue.tags} />
    </Editable>
  );
}

/* ──────────────────────────── Reviews ─────────────────────────── */

export function VenueReviews({
  reviews,
  averageRating,
}: {
  reviews: VenueReview[];
  averageRating: number;
}) {
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <Eyebrow as="div">Reviews{reviews.length > 0 ? ` (${reviews.length})` : ''}</Eyebrow>
        {reviews.length > 0 && (
          <span className="inline-flex items-center gap-1 text-15 font-medium">
            <Star size={14} style={{ fill: 'currentColor' }} aria-hidden="true" />
            {averageRating.toFixed(1)}
          </span>
        )}
      </div>
      {reviews.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No reviews yet. Be the first to share what this place is like.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {reviews.map((review) => (
            <Card key={review.id}>
              <CardContent>
                <div className="mb-2 flex items-start justify-between">
                  <div className="flex items-center gap-4">
                    <div
                      className="flex items-center justify-center rounded-full bg-muted text-sm font-semibold"
                      style={{ width: 36, height: 36 }}
                    >
                      {review.profiles?.display_name?.[0]?.toUpperCase() || 'U'}
                    </div>
                    <div>
                      <p className="text-sm font-semibold">
                        {review.profiles?.display_name || 'Anonymous'}
                      </p>
                      <div className="flex items-center" style={{ gap: 1 }}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            size={13}
                            style={{
                              fill: i < review.rating ? 'currentColor' : 'none',
                              color:
                                i < review.rating
                                  ? 'hsl(var(--foreground))'
                                  : 'hsl(var(--muted-foreground))',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {new Date(review.created_at).toLocaleDateString()}
                  </span>
                </div>
                {review.title && <p className="mb-1 text-sm font-semibold">{review.title}</p>}
                {review.content && (
                  <p className="text-sm text-muted-foreground" style={{ lineHeight: 1.6 }}>
                    {review.content}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

/* ──────────────────────────── Sidebar ─────────────────────────── */

interface VenueSidebarProps {
  venue: VenueWithRelations;
  onContentUpdated?: () => void;
  /** Other venues + events around this one, rendered as secondary map markers. */
  nearbyPoints?: EntityMapMarker[];
}

/**
 * Location, contact and the map — a body SECTION now, not the rail.
 *
 * The split is the point. Measured on prod, a typical venue put 301px in the
 * 1fr column and 1,028px in the 360px rail: the page's biggest and most
 * useful block (address, contact links, map) was squeezed into the narrow
 * column while the wide one held almost nothing. The rail was not the
 * problem — what was IN it was. This half moves to the body; the small
 * supplementary cards stay in `VenueSidebar` below.
 */
export function VenueLocationContact({
  venue,
  onContentUpdated,
  nearbyPoints = [],
}: VenueSidebarProps) {
  const { t } = useTranslation();
  const visitedLookup = useVisitedPlaceLookup();
  const hasMap = typeof venue.latitude === 'number' && typeof venue.longitude === 'number';
  const igHandle = instagramHandle(venue.instagram);
  // social_links is jsonb (Json on the generated row type), so narrow it to a
  // plain object before merging the dedicated `instagram` column into it.
  const storedLinks =
    venue.social_links &&
    typeof venue.social_links === 'object' &&
    !Array.isArray(venue.social_links)
      ? (venue.social_links as Record<string, unknown>)
      : {};
  const socialLinks = igHandle
    ? { ...storedLinks, instagram: buildProfileUrl('instagram', igHandle) }
    : storedLinks;
  const addressParts = venueAddressParts(venue);
  const addressFormat = useAddressFormatter(hasStructuredAddress(addressParts));
  const addressLines = addressFormat
    ? addressFormat.formatAddressLines(addressParts)
    : freeTextAddressLines(addressParts);
  const hasContact = Boolean(
    addressLines.length > 0 ||
    venue.phone ||
    contactEmail(venue.email) ||
    venue.website ||
    venue.booking_url ||
    hasSocialLinks(socialLinks),
  );

  if (!hasMap && !hasContact) return null;

  return (
    /* One card: the map runs edge to edge across its top (or left half from
       `lg`), the contact lines sit under it as one icon list, and Directions
       closes the list. The "Around this station" caption on a grey plate is
       gone — the section's own h2 already names the block. */
    <div
      data-testid="venue-location-card"
      className={cn(
        'overflow-hidden rounded-container bg-card shadow-soft',
        hasMap && hasContact && 'lg:grid lg:grid-cols-2',
      )}
    >
      {hasMap && (
        // A FRAME around the existing EntityMap, not a second map: the real
        // one already carries clustering, tile loading and the safety-gating
        // that hides venues in criminalising countries from signed-out readers.
        <div className="relative min-w-0">
          <EntityMap
            className="rounded-none!"
            center={[Number(venue.longitude), Number(venue.latitude)]}
            visitedLookup={visitedLookup}
            zoom={15}
            height={hasContact ? 280 : 240}
            markers={[
              {
                id: venue.id,
                lat: Number(venue.latitude),
                lng: Number(venue.longitude),
                name: venue.name ?? 'Venue',
                type: 'venues',
                primary: true,
                entityType: 'venue' as const,
                entityId: venue.id,
              },
              ...nearbyPoints,
            ]}
          />
          {nearbyPoints.length > 0 && (
            <div className="px-6 py-2">
              <NearbyMapLegend markers={nearbyPoints} />
            </div>
          )}
        </div>
      )}

      <div className="flex min-w-0 flex-col gap-4 p-6">
        {addressLines.length > 0 && (
          <div className="flex items-start gap-4">
            <MapPin
              size={18}
              className="mt-0.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div className="min-w-0">
              {/* The structured parts print in the country's own order
                  (src/lib/addressFormat.ts); without them this is the stored
                  free text. Inline editing still edits `address`: a changed
                  free text clears the structured parts (trg_venues_address_parts),
                  so the page then shows what was typed. */}
              <address className="text-15 not-italic" data-testid="venue-address">
                <Editable
                  contentType="venues"
                  recordId={venue.id}
                  field="address"
                  value={venue.address}
                  onSaved={onContentUpdated}
                  fieldOverride={{ type: 'text' }}
                >
                  {addressLines.map((line, index) => (
                    <span key={index} className="block">
                      {line}
                    </span>
                  ))}
                </Editable>
              </address>
            </div>
          </div>
        )}

        {venue.phone && (
          <div className="flex items-center gap-4">
            <Phone size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="text-15">
              <Editable
                contentType="venues"
                recordId={venue.id}
                field="phone"
                value={venue.phone}
                onSaved={onContentUpdated}
              >
                {/* Spaces and parens are not valid in a tel: URI (RFC 3966) and this
                    corpus is full of both; formatPhoneHref strips them so tapping the
                    number dials on mobile. Falls back to plain text when the stored
                    "phone" holds nothing dialable, rather than shipping a dead link. */}
                {formatPhoneHref(venue.phone) ? (
                  <a
                    href={formatPhoneHref(venue.phone) as string}
                    className="text-primary hover:underline"
                  >
                    {formatPhoneDisplay(venue.phone)}
                  </a>
                ) : (
                  formatPhoneDisplay(venue.phone)
                )}
              </Editable>
            </span>
          </div>
        )}

        {contactEmail(venue.email) && (
          <div className="flex items-center gap-4">
            <Mail size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 truncate text-15">
              <Editable
                contentType="venues"
                recordId={venue.id}
                field="email"
                value={venue.email}
                onSaved={onContentUpdated}
              >
                <a
                  href={`mailto:${contactEmail(venue.email)}`}
                  className="text-primary hover:underline"
                >
                  {contactEmail(venue.email)}
                </a>
              </Editable>
            </span>
          </div>
        )}

        {venue.website && (
          <div className="flex items-center gap-4">
            <Globe size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 truncate text-15">
              <Editable
                contentType="venues"
                recordId={venue.id}
                field="website"
                value={venue.website}
                onSaved={onContentUpdated}
              >
                {/* A known-dead or refused URL renders as TEXT, not as a link.
                    This block was ungated while the masthead button was gated, so
                    the page hid the broken link in one place and published it in
                    the other — and after the fact-strip dedup this became the
                    primary place a website appears at all. Reported as "the link
                    on this location does not work". */}
                {isPublishableLink(venue.url_status as VenueUrlStatus) ? (
                  <a
                    href={venue.website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-primary hover:underline"
                  >
                    {displayWebsite(venue.website)}
                  </a>
                ) : (
                  <span className="text-muted-foreground">{displayWebsite(venue.website)}</span>
                )}
              </Editable>
            </span>
          </div>
        )}

        {/* With no website, url_status was measured on this booking link
            (venue-url-checker probes website ?? booking_url). A closed venue
            takes no bookings. */}
        {venue.booking_url &&
          venue.booking_url !== venue.website &&
          !venue.closed_at &&
          (venue.website || isPublishableLink(venue.url_status as VenueUrlStatus)) && (
            <div className="flex items-center gap-4">
              <BedDouble size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              <a
                href={venue.booking_url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="min-w-0 truncate text-15 text-primary hover:underline"
              >
                {t('pages.hotelDetail.bookOn', 'Book on {{provider}}', {
                  provider: bookingProviderName(venue.booking_url),
                })}
              </a>
            </div>
          )}

        <EntitySocialLinks
          links={socialLinks}
          size="sm"
          exclude={venue.website ? ['website'] : undefined}
        />

        {hasMap && (
          <Button variant="outline" asChild className="self-start">
            <a href={directionsHref(venue)} target="_blank" rel="noopener noreferrer">
              <Navigation2 size={16} className="mr-2" aria-hidden="true" />
              {t('venues.detail.directions', 'Directions')}
            </a>
          </Button>
        )}
        <VenueSharedMobility venue={venue} />
      </div>
    </div>
  );
}

/**
 * What is left for the 360px rail: the destination safety card, recent
 * check-ins and the correction footnote — small, supplementary, and genuinely
 * rail-shaped.
 *
 * The Hours card that used to live here is GONE, not moved: the descriptor
 * already declares an `hours` section behind the identical
 * `hasUsableHours(venue.hours)` guard, so every venue with hours rendered them
 * twice — once as a section and once as a rail card.
 */
// The rail's cards (destination safety, report hint) were removed; the
// section strip beside it is rendered by SinglePage.
export function VenueSidebar(_props: VenueSidebarProps) {
  return null;
}
