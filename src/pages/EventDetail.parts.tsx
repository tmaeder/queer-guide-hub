import {
  withIndexedOccurrence,
  type IndexedOccurrence,
} from '../../supabase/functions/_shared/event-occurrence-timing';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { DescriptionText } from '@/components/content/DescriptionText';
import { isCityCentroid } from '@/lib/eventCoordinates';
import { scheduleSentence, type EventSchedule } from '@/lib/eventScheduleSentence';
import { formatPhoneHref } from '@/lib/formatPhone';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { format } from 'date-fns';
import { programmeDayOf } from '@/utils/eventProgrammeView';
import { formatPortTime, type CruisePort, type CruiseSailing } from '@/lib/cruise';
import {
  Calendar,
  ArrowLeftRight,
  MapPin,
  Clock,
  Phone,
  Globe,
  ImageIcon,
  Download,
  Ticket,
  ExternalLink,
  Luggage,
  Navigation2,
  Repeat,
  ShieldCheck,
  CircleCheck,
  Sparkles,
  Ship,
} from '@/components/icons';
import { EntitySocialLinks } from '@/components/entity/EntitySocialLinks';
import { buildProfileUrl } from '@/lib/social/registry';
import { ShareMenu } from '@/components/share/ShareMenu';
import { DetailActionBar } from '@/components/transit/DetailActionBar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { ReportButton } from '@/components/moderation/ReportButton';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { Editable } from '@/components/admin/inline/Editable';
import { EntityMap } from '@/components/map/EntityMap';
import { useNearbyMapPoints } from '@/hooks/useNearbyMapPoints';
import { MarkVisitedButton } from '@/components/marks/MarkVisitedButton';
import { AmenityDisplay } from '@/components/venues/AmenityDisplay';
import type { Database } from '@/integrations/supabase/types';
import { supabase } from '@/integrations/supabase/client';
import { fetchEventBySlugOrId } from '@/hooks/usePageFetchers';
import {
  hasPendingEventTime,
  formatEventTime,
  formatExpectedMonth,
  isDateOnlyEvent,
  isDateProjected,
} from '@/lib/event-time';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { formatCurrency } from '@/lib/currency';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useProfile } from '@/hooks/useProfile';
import { matchNeeds, needLabel } from '@/lib/accessibilityNeeds';
import { formatDateInZone, getTimezoneAbbr, isValidTimezone } from '@/utils/timezone';
import { StationRing } from '@/components/transit/StationRing';
import { NestedEntityCard } from '@/components/transit/NestedEntityCard';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { getEventLiveState } from '@/lib/event-countdown';
import { descriptionMentionsPrice, sameLink } from '@/lib/eventPractical';
import { eventTiming } from '@/lib/eventTiming';
import { eventLinkKind } from '@/lib/eventLinkAction';
import { eventAddressLine } from '@/lib/eventAddress';
import { GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';
import { type I18nMap } from '@/lib/localizeContent';
import { MachineTranslatedText } from '@/components/content/MachineTranslatedText';
import { useVisitedPlaceLookup } from '@/hooks/useVisitedPlaceLookup';
import { TripAction } from '@/components/trips/TripAction';
import { contactEmail } from '@/lib/entityContact';

export type EventWithRelations = Database['public']['Tables']['events']['Row'] & {
  social_links?: Record<string, string> | null;
  indexed_occurrence?: IndexedOccurrence | null;
  source_span?: { start_date: string; end_date: string | null };
  venues?: {
    id: string;
    slug?: string;
    name: string;
    address: string;
    city: string;
    state: string | null;
    country: string;
    phone: string | null;
    website: string | null;
    email: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null;
  cities?: {
    id: string;
    slug?: string;
    name: string;
    country_id?: string | null;
    countries?: {
      id: string;
      slug?: string;
      name: string;
      equality_score: number | null;
      lgbti_criminalization: Record<string, unknown> | null;
    } | null;
  } | null;
  countries?: {
    id: string;
    slug?: string;
    name: string;
    equality_score: number | null;
    lgbti_criminalization: Record<string, unknown> | null;
  } | null;
  festivals?: { id: string; name: string; slug: string | null } | null;
  /** The umbrella this event belongs to, when it is a programme child. */
  parent?: {
    id: string;
    slug: string;
    title: string;
    start_date: string;
    end_date: string | null;
    festivals?: { id: string; name: string; slug: string | null } | null;
  } | null;
  organizer?: {
    id: string;
    slug?: string;
    name: string;
    website: string | null;
    email: string | null;
    instagram: string | null;
    phone: string | null;
    organizer_handles: Record<string, string> | null;
  } | null;
  attendee_counts?: { going: number; interested: number };
  user_attendance?: string | null;
};

/**
 * The parent is embedded through the FK COLUMN (`parent:parent_event_id(...)`),
 * not the constraint name, and that is load-bearing for a SELF-referential FK.
 *
 * PostgREST registers `events_parent_event_id_fkey` as ONE-TO-MANY only --
 * `events(id)` to `events(parent_event_id)`, i.e. the CHILDREN -- so the hint
 * forms are wrong here in different ways. All three measured against prod:
 *
 *   parent:events!events_parent_event_id_fkey(...)  -> HTTP 400 PGRST200
 *   parent:events!parent_event_id(...)              -> 200 but `[]`, the children
 *   parent:parent_event_id(...)                     -> 200 and `null`, the parent
 *
 * The first form shipped in this PR and 400'd the WHOLE event query, so no
 * event loaded and every `/events/:slug` page rendered no `<h1>` at all -- it
 * is not a degraded embed, it takes the page down. `null` vs `[]` is the tell
 * for which direction PostgREST resolved, and it is the only tell while zero
 * rows carry a `parent_event_id`.
 *
 * NOTE: comments must stay OUTSIDE the template literal below -- its contents
 * are sent to PostgREST verbatim as the `select` parameter.
 */
export const EVENT_SELECT_FIELDS = `
  *,
  venues!venue_id(id, slug, name, address, city, state, country, phone, website, email, latitude, longitude),
  cities(id, slug, name, country_id, countries:country_id(id, slug, name, equality_score, lgbti_criminalization)),
  countries(id, slug, name, equality_score, lgbti_criminalization),
  festivals:festival_id(id, name, slug),
  parent:parent_event_id(id, slug, title, start_date, end_date, festivals:festival_id(id, name, slug)),
  organizer:venues!organizer_id(id, slug, name, website, email, instagram, phone, organizer_handles)
`;

export function resolveEventCountry(
  event: Pick<EventWithRelations, 'countries' | 'cities'> | null | undefined,
) {
  return event?.countries ?? event?.cities?.countries ?? null;
}

export async function fetchEvent(
  slug: string,
  userId: string | undefined,
): Promise<EventWithRelations | null> {
  const event = await fetchEventBySlugOrId<EventWithRelations>(slug, EVENT_SELECT_FIELDS, userId);
  if (!event) return null;
  const schedule = (event as unknown as { schedule?: { source?: string; kind?: string } }).schedule;
  if (schedule?.source !== 'agendaq-raw' || schedule.kind !== 'recurrence') return event;
  const now = new Date().toISOString();
  const { data, error } = await untypedFrom('event_dates')
    .select('open_at,close_at')
    .eq('event_id', event.id)
    .or(`close_at.gte.${now},and(close_at.is.null,open_at.gte.${now})`)
    .order('open_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return withIndexedOccurrence(event, error ? null : (data as IndexedOccurrence | null));
}

export async function exportEventToCalendar(event: EventWithRelations) {
  const { data, error } = await supabase.functions.invoke('calendar-export', {
    body: { eventId: event.id },
  });
  if (error) throw error;
  const blob = new Blob([data], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${event.title.replace(/[^a-zA-Z0-9]/g, '_')}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatEventDate(
  startDate: string,
  endDate?: string | null,
  timezone?: string | null,
  rangeLocale?: string,
) {
  const calendarZone = isDateOnlyEvent(startDate, endDate) ? 'UTC' : timezone;
  if (rangeLocale && endDate) {
    const rangeFormat = new Intl.DateTimeFormat(rangeLocale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(calendarZone && isValidTimezone(calendarZone) ? { timeZone: calendarZone } : {}),
    });
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (end >= start && rangeFormat.format(start) !== rangeFormat.format(end)) {
      return rangeFormat.formatRange(start, end);
    }
  }
  if (calendarZone && isValidTimezone(calendarZone)) {
    const start = formatDateInZone(startDate, calendarZone);
    const end = endDate ? formatDateInZone(endDate, calendarZone) : null;
    if (end && end !== start)
      return `${formatDateInZone(startDate, calendarZone, { weekday: 'short' })} - ${formatDateInZone(endDate!, calendarZone, { weekday: 'short' })}`;
    return formatDateInZone(startDate, calendarZone, { weekday: 'long', month: 'long' });
  }
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;
  if (end && format(start, 'yyyy-MM-dd') !== format(end, 'yyyy-MM-dd')) {
    return `${format(start, 'EEE, MMM d')} - ${format(end, 'EEE, MMM d, yyyy')}`;
  }
  return format(start, 'EEEE, MMMM d, yyyy');
}

export function getPriceDisplay(event: EventWithRelations) {
  if (event.is_free) return 'Free';
  if (event.price_min && event.price_max) {
    return event.price_min === event.price_max
      ? formatCurrency(event.price_min, event.currency)
      : `${formatCurrency(event.price_min, event.currency)} - ${formatCurrency(event.price_max, event.currency)}`;
  }
  if (event.price_min) return `From ${formatCurrency(event.price_min, event.currency)}`;
  return 'Price TBA';
}

/** Map liveness/status to a header pill. Returns null for routine "scheduled". */
function statusPill(
  event: EventWithRelations,
): { label: string; variant: 'destructive' | 'outline' | 'soft' } | null {
  const s = (event.liveness_status || event.status || '').toLowerCase();
  if (s.includes('cancel')) return { label: 'Cancelled', variant: 'destructive' };
  if (s.includes('postpon')) return { label: 'Postponed', variant: 'destructive' };
  if (s.includes('sold')) return { label: 'Sold out', variant: 'outline' };
  if (s.includes('moved_online') || s === 'online')
    return { label: 'Moved online', variant: 'soft' };
  // Last, so a cancelled or postponed event keeps the stronger label — those
  // say something the date does not.
  //
  // "Ended" is the corpus's DOMINANT state and had no chip at all: 39,795 of
  // 40,119 live events are in the past (324 upcoming), so the overwhelmingly
  // common case was the one the reader had to infer by parsing a date. It is
  // `outline`, not `destructive` — an event finishing is not a fault.
  if (isEventPast(event)) return { label: 'Ended', variant: 'outline' };
  return null;
}

/** Single definition of "already happened", shared by the chip and the page. */
export function isEventPast(event: EventWithRelations): boolean {
  // Shared with every preview, so a start-only event is not "Ended" one
  // second after doors open, and the event's own timezone decides "today".
  if (!event.start_date && !event.end_date) return false;
  return (
    eventTiming({
      start_date: event.start_date,
      end_date: event.end_date,
      timezone: event.timezone,
    }) === 'ended'
  );
}

function humanizeRecurrence(pattern: string | null | undefined): string {
  if (!pattern) return 'Recurring event';
  const p = pattern.toUpperCase();
  if (p.includes('DAILY')) return 'Repeats daily';
  if (p.includes('WEEKLY')) return 'Repeats weekly';
  if (p.includes('MONTHLY')) return 'Repeats monthly';
  if (p.includes('YEARLY')) return 'Repeats yearly';
  return 'Recurring event';
}

/** The user's accessibility needs this event is known to satisfy (auth-only). */
function useMatchedNeeds(event: EventWithRelations): string[] {
  const { profile } = useProfile();
  const prefs = (profile as { travel_preferences?: { accessibility_needs?: string[] } } | null)
    ?.travel_preferences;
  const needs = Array.isArray(prefs?.accessibility_needs) ? prefs.accessibility_needs : [];
  if (needs.length === 0) return [];
  const { matched } = matchNeeds(event.accessibility_attributes ?? [], needs);
  return matched.map((m) => needLabel(m.need));
}

/* ------------------------------------------------------------------ */
/* Live-state line — ticking countdown / happening-now / ended        */
/* ------------------------------------------------------------------ */

function LiveStateLine({ event }: { event: EventWithRelations }) {
  const reduced = useReducedMotion();
  const [now, setNow] = useState(() => Date.now());
  const state = getEventLiveState(event.start_date, event.end_date, now, event.timezone);
  const soon = state.kind === 'upcoming' && state.soon;

  useEffect(() => {
    if (state.kind === 'ended') return;
    const ms = reduced ? 60_000 : soon ? 1_000 : 60_000;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [state.kind, soon, reduced]);

  // A projected date is a guess: counting down to it would assert the day we don't know.
  if (event.indexed_occurrence === null || !state.label || isDateProjected(event)) return null;

  if (state.kind === 'live') {
    return (
      <span className="inline-flex items-center gap-2 text-15 font-medium">
        <span className="relative flex h-2.5 w-2.5">
          {!reduced && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-foreground/40" />
          )}
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-foreground" />
        </span>
        {state.label}
      </span>
    );
  }

  if (state.kind === 'ended') return null; // The masthead status already names this state.

  return (
    <span className="inline-flex items-center gap-1.5 text-15 font-medium text-foreground">
      <Clock size={15} aria-hidden="true" />
      {state.label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Hero — cover, eyebrow, title, location, live state                  */
/* ------------------------------------------------------------------ */

interface HeroProps {
  event: EventWithRelations;
  cityName: string | null | undefined;
  countryName: string | null | undefined;
  cityLink: string | null;
  countryLink: string | null;
  heroImage: string | null;
  onContentUpdated?: () => void;
}

/**
 * The in-app share payload. Built here rather than by the page, because
 * `ShareMenu` owns its own send-to-member dialog — see the note on its
 * `entity` prop below.
 */
function eventShareEntity(event: EventWithRelations) {
  return {
    entity_table: 'events',
    entity_id: event.id,
    title: event.title,
    subtitle: [
      isDateProjected(event)
        ? `Expected ${formatExpectedMonth(event.start_date)}`
        : formatEventDate(event.start_date, event.end_date, event.timezone),
      event.venues?.name,
    ]
      .filter(Boolean)
      .join(' · '),
    image_url: resolveEntityImage('event', event).url ?? null,
    path: `/events/${event.slug || event.id}`,
    gated: Boolean((event as { safety_gated?: boolean }).safety_gated),
  };
}

/**
 * The masthead action row (spine S5), on the shared `DetailActionBar`: one
 * primary verb (passed in by the decision card), save + share, and every rare
 * action behind the overflow menu.
 */
export function EventActions({
  event,
  onExportToCalendar,
  primary,
  primaryHref,
  more = [],
}: {
  event: EventWithRelations;
  onExportToCalendar?: () => void;
  primary?: ReactNode;
  /** Where the primary action links, so a Website item to the same page is dropped. */
  primaryHref?: string | null;
  /** Extra overflow items, listed before the generic ones. */
  more?: ReactNode[];
}) {
  const { t } = useTranslation();
  const imageUrl = resolveEntityImage('event', event).url;
  return (
    <DetailActionBar
      primary={primary}
      save={<FavoriteButton itemId={event.id} type="event" size="tap" />}
      share={
        <ShareMenu
          url={
            typeof window !== 'undefined'
              ? window.location.href
              : `https://queer.guide/events/${event.slug ?? event.id}`
          }
          title={event.title}
          label={t('events.share', 'Share')}
          variant="ghost"
          size="default"
          entity={eventShareEntity(event)}
        />
      }
      more={[
        ...more,
        onExportToCalendar && (
          <Button key="calendar" variant="ghost" onClick={onExportToCalendar}>
            <Download size={16} className="mr-2" aria-hidden="true" />
            {t('events.detail.calendar', 'Calendar')}
          </Button>
        ),
        // The primary action already opens this page (ticket URL is the
        // homepage): one action, not "Book tickets" and "Website" to one URL.
        event.website && !sameLink(event.website, primaryHref) && (
          <a
            key="website"
            href={event.website}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-element px-4 text-15 font-medium no-underline hover:bg-muted"
          >
            <Globe size={16} aria-hidden="true" />
            {t('common.website', 'Website')}
          </a>
        ),
        imageUrl && (
          <a
            key="image"
            href={imageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center rounded-element px-4 text-15 font-medium no-underline hover:bg-muted"
          >
            <ImageIcon size={16} aria-hidden="true" />
            {t('events.detail.viewImage', 'View image')}
          </a>
        ),
        <MarkVisitedButton key="visited" entityType="event" entityId={event.id} kind="visited" />,
        <ReportButton
          key="report"
          showLabel
          contentType="events"
          contentId={event.id}
          contentName={event.title}
        />,
      ]}
      admin={
        <AdminEditButton
          contentType="events"
          contentId={event.id}
          contentName={event.title}
          currentData={event as unknown as Record<string, unknown>}
          exportable
        />
      }
    />
  );
}

export function eventStatusLabel(event: EventWithRelations): string | undefined {
  return statusPill(event)?.label;
}

/**
 * The masthead's standfirst — where this event is, and whether it is still on.
 *
 * `DetailMasthead` owns the bullet, eyebrow, title and status chip, so this is
 * only what sits under them. It is a `<div>`, not a `<p>`, because it carries
 * links and a live-state line; `SinglePage`'s `lead` slot wraps its child in a
 * paragraph, so this goes in the slot below it instead.
 *
 * The hero photograph is gone. It was a 380px bed with the title lying on a
 * scrim; the photo is now `PhotoInset` in the body, on the same 3px frame as
 * the map — the treatment every other single uses.
 */
/**
 * The event's free-text venue name, or null when it only repeats the city.
 * Imports often fill `venue_name` with the city itself ("Columbus" for
 * Columbus Pride), which printed the place twice: "Columbus, Columbus,
 * United States". A city name is not a venue, so it is dropped here and
 * the city line carries it once.
 */
export function eventVenueText(
  event: EventWithRelations,
  cityName: string | null | undefined,
  shipName?: string | null,
): string | null {
  const name = event.venue_name?.trim();
  if (!name) return null;
  const norm = (v: string) => v.trim().toLocaleLowerCase();
  // A cruise import may put the SHIP in venue_name. A ship is not a place
  // to travel to, so it is shown as the ship, not beside a map pin.
  if (shipName?.trim() && norm(shipName) === norm(name)) return null;
  const cities = [cityName, event.cities?.name, event.city].filter((c): c is string =>
    Boolean(c && c.trim()),
  );
  return cities.some((c) => norm(c) === norm(name)) ? null : name;
}

/**
 * The port a cruise sails from: the first called port with a city. For a
 * cruise this, not the ship, is the answer to "how do I get there".
 */
export function cruiseEmbarkationPort(
  sailing: CruiseSailing | null | undefined,
): CruisePort | null {
  if (!sailing?.ports?.length) return null;
  const ordered = [...sailing.ports].sort((a, b) => a.seq - b.seq);
  return ordered.find((p) => !p.is_sea_day && p.city) ?? null;
}

export function EventMasthead({
  event,
  cityName,
  countryName,
  cityLink,
  countryLink,
}: Omit<HeroProps, 'heroImage' | 'onContentUpdated'>) {
  const { t } = useTranslation();
  const parentSpan =
    event.parent?.start_date &&
    (() => {
      const s = new Date(event.parent.start_date);
      const e = new Date(event.parent.end_date ?? event.parent.start_date);
      if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '';
      return format(s, 'yyyy-MM-dd') === format(e, 'yyyy-MM-dd')
        ? format(s, 'd MMM')
        : `${format(s, 'd MMM')} – ${format(e, 'd MMM')}`;
    })();
  const dayOf = event.parent?.start_date
    ? programmeDayOf(event.start_date, event.parent.start_date, event.parent.end_date)
    : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-1.5 text-body-lg text-muted-foreground">
          <MapPin size={16} className="shrink-0" aria-hidden="true" />
          <span>
            {event.venues?.id ? (
              <LocalizedLink
                to={`/venues/${event.venues.slug || event.venues.id}`}
                className="hover:underline"
              >
                {event.venues.name}
              </LocalizedLink>
            ) : (
              (eventVenueText(event, cityName) ?? '')
            )}
            {cityName && (
              <>
                {event.venues?.name || eventVenueText(event, cityName) ? ', ' : ''}
                {cityLink ? (
                  <LocalizedLink to={cityLink} className="hover:underline">
                    {cityName}
                  </LocalizedLink>
                ) : (
                  cityName
                )}
              </>
            )}
            {countryName && (
              <>
                {', '}
                {countryLink ? (
                  <LocalizedLink to={countryLink} className="hover:underline">
                    {countryName}
                  </LocalizedLink>
                ) : (
                  countryName
                )}
              </>
            )}
          </span>
        </span>
        <LiveStateLine event={event} />
      </div>

      {(event.parent?.id || event.festivals?.id) && (
        <nav
          aria-label={t('events.festivalBreadcrumb', 'Festival and edition')}
          className="text-13 text-muted-foreground"
        >
          <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
            {(event.festivals ?? event.parent?.festivals)?.slug && (
              <li>
                <LocalizedLink
                  to={`/festivals/${(event.festivals ?? event.parent?.festivals)!.slug}`}
                >
                  {(event.festivals ?? event.parent?.festivals)!.name}
                </LocalizedLink>
              </li>
            )}
            {(event.festivals ?? event.parent?.festivals)?.slug && <li aria-hidden="true">→</li>}
            <li>
              {event.parent ? (
                <LocalizedLink to={`/events/${event.parent.slug || event.parent.id}`}>
                  {t('events.editionBreadcrumb', '{{year}} edition', {
                    year: event.parent.start_date.slice(0, 4),
                  })}
                </LocalizedLink>
              ) : (
                <span aria-current="page">
                  {t('events.editionBreadcrumb', '{{year}} edition', {
                    year: event.start_date.slice(0, 4),
                  })}
                </span>
              )}
            </li>
            {event.parent && (
              <>
                <li aria-hidden="true">→</li>
                <li aria-current="page">{event.title}</li>
              </>
            )}
          </ol>
          {parentSpan && (
            <p>
              {parentSpan}
              {dayOf &&
                ` · ${t('events.detail.programmeDayOf', 'day {{day}} of {{of}}', { day: dayOf.day, of: dayOf.of })}`}
            </p>
          )}
        </nav>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Fact strip — date / time / price / ages, the canonical glance       */
/* ------------------------------------------------------------------ */

export function EventFactStrip({
  event,
  showEventTz,
  setShowEventTz,
  priceOverride,
  timeOverride,
}: {
  event: EventWithRelations;
  showEventTz: boolean;
  setShowEventTz: (fn: (prev: boolean) => boolean) => void;
  priceOverride?: ReactNode;
  timeOverride?: string;
}) {
  const { t, i18n } = useTranslation();
  const eventZone = event.timezone && isValidTimezone(event.timezone) ? event.timezone : null;
  const zone = showEventTz ? eventZone : null;
  const displayedZone = zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoneName = getTimezoneAbbr(displayedZone, event.start_date);
  // A projected date is a month estimate, so its clock time means nothing.
  const timePending = hasPendingEventTime(event) || isDateProjected(event);
  const dateOnly =
    Boolean(timeOverride) ||
    timePending ||
    event.indexed_occurrence === null ||
    isDateOnlyEvent(event.start_date, event.end_date);
  const ageRestriction = event.age_restriction;

  // `events.schedule` carries 141 rules on prod and until now NOTHING rendered
  // them — a weekly class showed a single date and read as a one-off.
  //
  // "(from past dates)" is words, not a badge: 139 of the 141 are inferred from
  // observed dates and never confirmed by anyone, and presenting that identically
  // to an organiser-stated time would overstate what we know. Plain text also needs
  // no styling to survive every context, and colour may never be the only cue.
  // Read through a narrow cast: `events.schedule` shipped in the schedule-model
  // migration but `src/integrations/supabase/types.ts` has not been regenerated
  // since, so the generated Row type does not know the column yet. Regenerating
  // that file is a wholesale rewrite whose diff would swamp this change and
  // collide with the other sessions working in this repo today — worth doing, but
  // as its own commit, not smuggled in here.
  const schedule = scheduleSentence(
    (event as unknown as { schedule?: EventSchedule | null }).schedule,
  );

  // getPriceDisplay has no max-only branch, so a filled price_max with no
  // price_min would otherwise fall through to "Check with the organiser".
  const price =
    getPriceDisplay(event) === 'Price TBA' && event.price_max
      ? t('events.detail.priceUpTo', 'Up to {{price}}', {
          price: formatCurrency(event.price_max, event.currency),
        })
      : getPriceDisplay(event);
  const facts = [
    {
      label: timeOverride ? t('events.tour.packageDates') : t('events.detail.time', 'Time'),
      value: (
        <>
          <span>
            {timeOverride ??
              (timePending
                ? event.status === 'completed'
                  ? t('events.detail.timeUnknown', 'Start time unknown')
                  : t('events.detail.timePending', 'Time to be announced')
                : event.indexed_occurrence === null
                  ? t('events.detail.notListed', 'Not listed')
                  : formatEventTime(event.start_date, event.end_date, zone))}
          </span>
          {!dateOnly &&
            (eventZone ? (
              <button
                type="button"
                onClick={() => setShowEventTz((prev) => !prev)}
                className="flex min-h-11 items-center gap-1.5 text-2xs font-medium text-muted-foreground underline decoration-dotted underline-offset-4 hover:text-foreground"
              >
                {showEventTz
                  ? t('events.detail.eventTime', 'Event time')
                  : t('events.detail.yourTime', 'Your time')}
                {zoneName && ` · ${zoneName}`}
                {/* The action rides after the visible text so the accessible
                    name still starts with what is on screen (WCAG 2.5.3). */}
                <span className="sr-only">
                  {', '}
                  {showEventTz
                    ? t('events.detail.showMyTime', 'Show my time')
                    : t('events.detail.showEventTime', 'Show event time')}
                </span>
                <ArrowLeftRight size={12} aria-hidden="true" />
              </button>
            ) : (
              <span className="mt-1 block text-2xs font-medium text-muted-foreground">
                {t('events.detail.yourTime', 'Your time')}
                {zoneName && ` · ${zoneName}`}
              </span>
            ))}
        </>
      ),
    },
    {
      label: t('events.detail.price', 'Entry'),
      // Unknown entry is left out like an unknown age or capacity: "Entry:
      // Not listed" took a slot in the glance row to say nothing.
      // Unknown entry on an upcoming event is an essential unknown, so it is
      // named rather than hidden; a past event needs no entry advice.
      value:
        priceOverride !== undefined
          ? priceOverride
          : event.is_free
            ? t('events.free', 'Free')
            : price !== 'Price TBA'
              ? price
              : isEventPast(event)
                ? null
                : // No structured price, but the imported description quotes one:
                  // point there rather than contradict it with "ask the organiser".
                  descriptionMentionsPrice(event.description)
                  ? t('events.detail.entryInDescription', 'See prices in About')
                  : t('events.detail.entryUnknown', 'Check with the organiser'),
    },
    {
      label: t('events.detail.address', 'Address'),
      value: eventAddressLine({
        venueName: event.venues?.name ?? event.venue_name,
        address: event.venues?.address || event.address,
        city: event.cities?.name ?? event.city,
      }),
    },
    { label: t('events.detail.ages', 'Age'), value: ageRestriction },
    // Editor-entered, NULL by default: absent rows render nothing.
    { label: t('events.detail.admission', 'Admission'), value: event.admission_rules },
    { label: t('events.detail.dressCode', 'Dress code'), value: event.dress_code },
    {
      label: t('events.detail.capacity', 'Capacity'),
      value: event.max_attendees && event.max_attendees > 0 ? event.max_attendees : null,
    },
    ...(schedule
      ? [
          {
            label: t('events.detail.schedule', 'Schedule'),
            value: schedule.inferred ? `${schedule.text} (from past dates)` : schedule.text,
          },
        ]
      : []),
  ].filter((fact) => fact.value !== null && fact.value !== undefined && fact.value !== '');

  return (
    <dl className="grid grid-cols-2 items-start gap-x-6 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-8">
      <div className="col-span-2 min-w-0 sm:basis-72 lg:basis-80">
        <dt className="mb-1 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-label text-muted-foreground">
          <Calendar size={14} className="text-foreground" aria-hidden="true" />
          {t('events.detail.date', 'Date')}
        </dt>
        <dd className="max-w-xl text-xl font-bold leading-tight tracking-tight text-pretty">
          {isDateProjected(event)
            ? t('events.detail.dateExpected', 'Expected {{month}} · date not yet confirmed', {
                month: formatExpectedMonth(event.start_date, i18n.language || 'en'),
              })
            : formatEventDate(event.start_date, event.end_date, zone, i18n.language || 'en')}
        </dd>
      </div>
      {facts.map((fact) => (
        <div key={fact.label} className="min-w-0 sm:max-w-xs sm:basis-auto">
          <dt className="mb-1 text-2xs font-bold uppercase tracking-label text-muted-foreground">
            {fact.label}
          </dt>
          <dd className="break-words text-15 font-medium leading-snug">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The attend decision in one block: date, time and timezone, entry, address,
 * then the primary action and its caveat. Rendered at the head of the page so
 * nothing social or decorative sits between the title and these facts.
 */
export function EventDecisionSummary({
  event,
  isPast,
  showEventTz,
  setShowEventTz,
  action,
  priceOverride,
  timeOverride,
}: {
  event: EventWithRelations;
  isPast: boolean;
  showEventTz: boolean;
  setShowEventTz: (fn: (prev: boolean) => boolean) => void;
  action: ReactNode;
  priceOverride?: ReactNode;
  timeOverride?: string;
}) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t('events.detail.summary', 'Event summary')}
      data-testid="event-decision-summary"
      className="flex w-full flex-col gap-4 rounded-container bg-card p-6"
    >
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <div className="min-w-0 flex-[1_1_36rem]">
          <ErrorBoundary section="event-fact-strip" fallback={null}>
            <EventFactStrip
              event={event}
              showEventTz={showEventTz}
              setShowEventTz={setShowEventTz}
              priceOverride={priceOverride}
              timeOverride={timeOverride}
            />
          </ErrorBoundary>
        </div>
        <ErrorBoundary section="event-decision-card" fallback={null}>
          {action}
        </ErrorBoundary>
      </div>
      <EventPlanHint event={event} isPast={isPast} />
    </section>
  );
}

export function EventPlanHint({ event, isPast }: { event: EventWithRelations; isPast: boolean }) {
  const { t } = useTranslation();
  const delivery = (event.liveness_status || event.status || '').toLowerCase();
  const online = delivery === 'online' || delivery.includes('moved_online');
  // A cruise's place is its departure port (the event's city); the ship is
  // not a venue, so a cruise with no venue_name is not "missing" one.
  const cruiseWithPort =
    event.event_type === 'cruise' && Boolean(event.cities?.name?.trim() || event.city?.trim());
  const hasVenue =
    online ||
    cruiseWithPort ||
    Boolean(
      event.venues?.name?.trim() ||
      event.venue_name?.trim() ||
      event.venues?.address?.trim() ||
      event.address?.trim(),
    );
  const source = event.website || event.ticket_url;
  const message = isPast
    ? t('events.detail.archiveHint', 'This stop has passed.')
    : !hasVenue
      ? t('events.detail.venueMissing', 'Venue details aren’t listed here.')
      : event.is_free && event.ticket_url
        ? t('events.detail.freeBooking', 'Free entry. Check the ticket link for booking details.')
        : !event.is_free && !event.ticket_url && event.website
          ? t('events.detail.noBookingLink', 'No booking link is listed here.')
          : null;
  if (!message) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-13 text-muted-foreground">
      <StationRing state={isPast ? 'done' : 'open'} track="blue" className="shrink-0" />
      <span>{message}</span>
      {isPast ? (
        <LocalizedLink
          to="/events"
          className="inline-flex min-h-6 items-center gap-1 py-1 font-semibold text-foreground no-underline hover:underline"
        >
          {t('events.detail.nextOuting', 'Find your next outing')}{' '}
          <Navigation2 size={12} aria-hidden="true" />
        </LocalizedLink>
      ) : source && (!hasVenue || !event.ticket_url) ? (
        <a
          href={source}
          target="_blank"
          rel="noopener noreferrer"
          className="py-1 font-semibold text-foreground hover:underline"
        >
          {t('events.detail.checkDetails', 'Check event details')}
        </a>
      ) : null}
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* For-you line — auth-aware personalization, only what's true         */
/* ------------------------------------------------------------------ */

export function EventForYou({
  event,
  isInTrip,
  tripCount,
}: {
  event: EventWithRelations;
  isInTrip?: boolean;
  tripCount?: number;
}) {
  const matchedNeeds = useMatchedNeeds(event);
  const chips: ReactNode[] = [];

  if (isInTrip && tripCount) {
    chips.push(
      <Badge key="trip" variant="soft" className="gap-1.5">
        <Luggage size={13} aria-hidden="true" />
        In {tripCount} of your trip{tripCount !== 1 ? 's' : ''}
      </Badge>,
    );
  }
  for (const need of matchedNeeds) {
    chips.push(
      <Badge key={`need-${need}`} variant="secondary" className="gap-1.5 rounded-badge">
        <CircleCheck size={13} aria-hidden="true" />
        Matches your needs: {need}
      </Badge>,
    );
  }

  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 text-13 text-muted-foreground">
        <Sparkles size={13} aria-hidden="true" />
        For you
      </span>
      {chips}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* One shared action group for desktop and mobile                     */
/* ------------------------------------------------------------------ */

interface DecisionCardProps {
  event: EventWithRelations;
  user: { id: string } | null;
  isPast: boolean;
  userAttendance: string | null;
  onAttendanceUpdate: (status: 'going' | 'interested' | 'not_going') => void;
  onExportToCalendar: () => void;
}

export function EventDecisionCard({
  event,
  user,
  isPast,
  userAttendance,
  onAttendanceUpdate,
  onExportToCalendar,
}: DecisionCardProps) {
  const { t } = useTranslation();
  const ticketHref = !isPast ? event.ticket_url : null;
  // Label from the destination: a promoter page or an organiser's opening
  // hours page is not a ticket shop.
  const linkKind = eventLinkKind(ticketHref, { isFree: event.is_free });
  const trip = !isPast && (
    <TripAction
      key="trip"
      intent={{ kind: 'add_entity', entity: eventTripEntity(event) }}
      source="event-detail-decision"
      className="max-w-full"
    />
  );
  const attendance =
    !isPast && user
      ? (['going', 'interested'] as const).map((status) => (
          <Button
            key={status}
            variant="ghost"
            onClick={() => onAttendanceUpdate(userAttendance === status ? 'not_going' : status)}
            aria-pressed={userAttendance === status}
          >
            {userAttendance === status && (
              <CircleCheck size={16} className="mr-2" aria-hidden="true" />
            )}
            {status === 'going'
              ? t('events.detail.going', 'Going')
              : t('events.interested', 'Interested')}
          </Button>
        ))
      : [];
  return (
    <div data-testid="event-actions">
      <EventActions
        event={event}
        onExportToCalendar={onExportToCalendar}
        primaryHref={ticketHref}
        primary={
          ticketHref ? (
            <Button asChild>
              <a href={ticketHref} target="_blank" rel="noopener noreferrer">
                {linkKind === 'tickets' ? (
                  <Ticket size={16} className="mr-2" aria-hidden="true" />
                ) : (
                  <ExternalLink size={16} className="mr-2" aria-hidden="true" />
                )}
                {linkKind === 'tickets'
                  ? t('events.detail.bookTickets', 'Book tickets')
                  : linkKind === 'register'
                    ? t('events.detail.register', 'Register')
                    : t('events.detail.officialDetails', 'Official event details')}
              </a>
            </Button>
          ) : (
            trip || undefined
          )
        }
        more={[ticketHref ? trip : null, ...attendance]}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* About — description, recurrence/festival, accessibility, source     */
/* ------------------------------------------------------------------ */

export function hasEventAboutContent(event: EventWithRelations): boolean {
  return Boolean(
    event.description ||
    event.is_recurring ||
    event.accessibility_attributes?.length ||
    event.accessibility_notes,
  );
}

export function EventAbout({
  event,
  onContentUpdated,
}: {
  event: EventWithRelations;
  onContentUpdated?: () => void;
}) {
  const { t } = useTranslation();
  // Display only. `<Editable value>` keeps the base column so an admin edits
  // the English source of record rather than overwriting it with a translation.
  const hasAccessibility =
    (event.accessibility_attributes?.length ?? 0) > 0 || Boolean(event.accessibility_notes);
  const accessibilityFromVenue =
    (event.field_provenance as { accessibility_attributes?: { source?: string } } | null)
      ?.accessibility_attributes?.source === 'venue';
  if (!hasEventAboutContent(event)) return null;

  return (
    <div className="flex flex-col gap-8">
      {event.description && (
        <section>
          {/* request_translation queues the title together with the description. */}
          <MachineTranslatedText
            entityType="events"
            entityId={event.id}
            original={event.description}
            i18n={(event as { description_i18n?: unknown }).description_i18n as I18nMap}
          >
            {(displayDescription) => (
              <Editable
                contentType="events"
                recordId={event.id}
                field="description"
                value={event.description}
                onSaved={onContentUpdated}
                fieldOverride={{ type: 'textarea' }}
                as="div"
              >
                {/* The CMS stores HTML; plain text keeps its glossary links. */}
                <DescriptionText
                  text={displayDescription}
                  className="max-w-[68ch] text-body-lg leading-[1.7] text-foreground/90"
                >
                  {(text) => <GlossaryLinkedText text={text} />}
                </DescriptionText>
              </Editable>
            )}
          </MachineTranslatedText>
        </section>
      )}

      {event.is_recurring && (
        <div className="flex flex-wrap gap-2">
          {event.is_recurring && (
            <Badge variant="soft" className="gap-1.5">
              <Repeat size={13} aria-hidden="true" />
              {humanizeRecurrence(event.recurrence_pattern)}
            </Badge>
          )}
        </div>
      )}

      {hasAccessibility && (
        <section>
          {/* Facts about the building come from the venue, not from the organiser. */}
          <Eyebrow as="div" className="mb-2">
            {accessibilityFromVenue
              ? t('events.detail.venueAccessibility', 'Accessibility of the venue')
              : t('events.detail.accessibility', 'Accessibility')}
          </Eyebrow>
          <AmenityDisplay
            accessibility={event.accessibility_attributes}
            accessibilityNotes={event.accessibility_notes}
          />
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Who's going — counts + people-to-meet                               */
/* ------------------------------------------------------------------ */

export function EventWhoIsGoing({
  event,
  user,
  isPast,
}: {
  event: EventWithRelations;
  user: { id: string } | null;
  isPast: boolean;
}) {
  const { t } = useTranslation();
  const going = event.attendee_counts?.going ?? 0;
  const interested = event.attendee_counts?.interested ?? 0;

  return (
    <div className="flex flex-col gap-4">
      {/* No heading of its own. `SingleSection` already renders "Who's going"
          as the section h2, so this printed the same words twice — and worse,
          that second h2 is what hid the empty-section bug below from
          `e2e/singles.spec.ts`, whose guard strips only the FIRST heading's
          text before asking whether anything is left. */}
      {(going > 0 || interested > 0) && (
        <p className="text-sm text-muted-foreground">
          {going} going · {interested} interested
        </p>
      )}

      {going === 0 && interested === 0 && !isPast && (
        <p className="text-sm text-muted-foreground">
          {user
            ? t('events.rsvpEmptyMember', 'No RSVPs yet. Be the first.')
            : /* Was "sign in to RSVP and see who else is going" — but nobody had
                 RSVP'd, so the second half promised a list that was empty by
                 definition. Offer only what signing in actually gives. */
              t('events.rsvpEmptyAnon', 'No RSVPs yet. Sign in to be the first.')}
        </p>
      )}
    </div>
  );
}

/**
 * Whether the "Who's going" section has anything to say — read by the page so
 * the SECTION can be dropped, not just its body.
 *
 * Now that the people rail has moved to the footer, the section's content is
 * entirely deterministic from the row: a count when anyone has RSVP'd, or the
 * "be the first" prompt while the event is still ahead. Once it is over with
 * no RSVPs there is nothing to say, which is the state 99.2% of the corpus is
 * in (39,795 of 40,119 live events have finished).
 *
 * Deliberately NOT a function of the signed-in user. The first version of this
 * guard returned `Boolean(user)` on the grounds that a signed-in reader could
 * still get the people rail — but "could" is not "does": the rail returns null
 * whenever discovery finds no matches, which is the ordinary cold-start
 * result. CI caught it because its chromium project carries an admin
 * storageState, so it runs signed IN where the local check had run signed out.
 * A guard that depends on what another component *might* render is the same
 * mistake as no guard at all.
 */
export function hasWhoIsGoingContent(
  event: EventWithRelations,
  isPast: boolean,
  signedIn = false,
): boolean {
  const going = event.attendee_counts?.going ?? 0;
  const interested = event.attendee_counts?.interested ?? 0;
  if (going > 0 || interested > 0) return true;
  // The "be the first" prompt is only worth a section for a member, who can
  // RSVP from the action row. For a signed-out reader it was a whole section
  // (and a rail station) that said only "sign in".
  return !isPast && signedIn;
}

/* ------------------------------------------------------------------ */
/* Where — map, venue contact, organizer, safety                       */
/* ------------------------------------------------------------------ */

export function hasEventWhereContent(
  event: EventWithRelations,
  sailing?: CruiseSailing | null,
): boolean {
  return Boolean(
    cruiseEmbarkationPort(sailing) ||
    sailing?.ship_name ||
    event.venues?.name ||
    event.venue_name ||
    event.address?.trim() ||
    event.organizer ||
    event.organizer_name ||
    Object.values(event.social_links ?? {}).some(Boolean),
  );
}

interface WhereProps {
  event: EventWithRelations;
  /** `| null` matches what `useRef<HTMLDivElement>(null)` actually produces —
   *  without it this prop was the single baselined TS2322 on the event page. */
  venueRef: RefObject<HTMLDivElement | null>;
  onOrganizerClick: (organizer: string) => void;
  /** The cruise sailing, when the event is a cruise with one. */
  sailing?: CruiseSailing | null;
}

export function EventWhere({ event, venueRef, onOrganizerClick, sailing }: WhereProps) {
  const visitedLookup = useVisitedPlaceLookup();
  // The city's midpoint is no position for a pin or for directions.
  const own = isCityCentroid(event) ? null : event;
  const lat = own?.latitude ?? event.venues?.latitude;
  const lng = own?.longitude ?? event.venues?.longitude;
  const { t, i18n } = useTranslation();
  const address = event.venues?.address?.trim() || event.address?.trim() || null;
  const embark = cruiseEmbarkationPort(sailing);
  const shipName = sailing?.ship_name?.trim() || null;
  const venueText = eventVenueText(event, event.cities?.name ?? event.city ?? null, shipName);
  const hasNamedVenue = Boolean(event.venues?.name || venueText);
  const hasMap =
    !embark &&
    (hasNamedVenue || Boolean(address)) &&
    typeof lat === 'number' &&
    typeof lng === 'number';
  // Without a position: the street address, or the venue's name when the row
  // only had the city's midpoint. City and country are added unless already in it.
  const place = address ?? (own ? null : (event.venues?.name ?? venueText));
  const destination = embark?.city
    ? [embark.city.name, embark.country?.name].filter(Boolean).join(', ')
    : hasMap
      ? `${lat},${lng}`
      : place
        ? [event.cities?.name || event.city, event.countries?.name || event.country]
            .filter((part): part is string => Boolean(part))
            .reduce(
              (line, part) =>
                line.toLocaleLowerCase().includes(part.toLocaleLowerCase())
                  ? line
                  : `${line}, ${part}`,
              place,
            )
        : null;
  // The port's own wall-clock date and time, as the itinerary prints them:
  // port_date is a plain date, so it is formatted in UTC to stay on that day.
  const embarkDate = embark?.port_date ? new Date(`${embark.port_date}T00:00:00Z`) : null;
  const embarkDepart = formatPortTime(embark?.depart_time ?? null);
  const embarkWhen = [
    embarkDate && !Number.isNaN(embarkDate.getTime())
      ? new Intl.DateTimeFormat(i18n.language || 'en', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(embarkDate)
      : null,
    embarkDepart ? t('events.cruise.departs', 'Departs {{time}}', { time: embarkDepart }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const org = event.organizer;
  const handles = org?.organizer_handles ?? {};

  // Social platforms render as icons through EntitySocialLinks (one
  // presentation and one order site-wide); only email/phone stay text buttons.
  const orgSocialLinks: Record<string, string> = {};
  const contacts: Array<{ label: string; href: string }> = [];
  if (org) {
    const website = org.website || handles.website;
    if (website) orgSocialLinks.website = website;
    const insta = org.instagram || handles.instagram;
    if (insta) orgSocialLinks.instagram = buildProfileUrl('instagram', insta);
    if (handles.telegram) orgSocialLinks.telegram = buildProfileUrl('telegram', handles.telegram);
    if (handles.bluesky) orgSocialLinks.bluesky = buildProfileUrl('bluesky', handles.bluesky);
    const orgEmail = contactEmail(org.email);
    if (orgEmail) contacts.push({ label: 'Email', href: `mailto:${orgEmail}` });
    const orgTel = formatPhoneHref(org.phone);
    if (orgTel) contacts.push({ label: 'Call', href: orgTel });
  }
  const hasOrgLinks = Object.keys(orgSocialLinks).length > 0 || contacts.length > 0;

  const hasOrganizer = Boolean(org || event.organizer_name);

  const nearby = useNearbyMapPoints({
    lat: typeof lat === 'number' ? lat : null,
    lng: typeof lng === 'number' ? lng : null,
    excludeType: 'event',
    excludeId: event.id,
    enabled: hasMap,
  });

  return (
    <div className="flex flex-col gap-6">
      <div ref={venueRef} className="flex flex-col gap-4">
        {hasMap && (
          <EntityMap
            center={[Number(lng), Number(lat)]}
            visitedLookup={visitedLookup}
            zoom={15}
            height={220}
            markers={[
              {
                id: event.id,
                lat: Number(lat),
                lng: Number(lng),
                name: event.title ?? 'Event',
                subtitle: event.venues?.name,
                type: 'events',
                primary: true,
                entityType: 'event' as const,
                entityId: event.id,
              },
              ...nearby,
            ]}
          />
        )}
        {event.venues ? (
          // Spec module 08 — REQUIRED on events, and the spec's own example
          // of it ("the venue on an event"). It leads with the VENUE's
          // bullet, not the event's, per rule 4: the reader should be able
          // to tell it links to a different type before clicking.
          //
          // Only the linked-venue branch becomes a card. `venue_name` below
          // is free text with no venue row behind it, so there is nothing to
          // link to — rendering it as a card would promise a page that does
          // not exist.
          <NestedEntityCard
            type="venue"
            eyebrow="Venue"
            name={event.venues.name}
            description={
              eventAddressLine({
                venueName: event.venues.name,
                address,
                city: event.venues.city,
                region: event.venues.state,
                country: event.venues.country,
              }) ?? undefined
            }
            href={`/venues/${event.venues.slug ?? event.venues.id}`}
            actionLabel="Open venue"
          />
        ) : embark?.city ? (
          <div className="flex items-start gap-2" data-testid="cruise-embarkation">
            <MapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
            <p className="text-sm">
              <span className="text-muted-foreground">
                {t('events.detail.embarkation', 'Embarkation')}:{' '}
              </span>
              {embark.city.slug ? (
                <LocalizedLink to={`/city/${embark.city.slug}`} className="font-medium">
                  {embark.city.name}
                </LocalizedLink>
              ) : (
                <span className="font-medium">{embark.city.name}</span>
              )}
              {embark.country?.name ? `, ${embark.country.name}` : ''}
              {embarkWhen ? <span className="text-muted-foreground"> · {embarkWhen}</span> : null}
            </p>
          </div>
        ) : (
          venueText && (
            <div className="flex items-start gap-2">
              <MapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
              <p className="text-sm font-medium">{venueText}</p>
            </div>
          )
        )}
        {shipName && (
          <div className="flex items-start gap-2" data-testid="cruise-ship">
            <Ship size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
            <p className="text-sm">
              <span className="text-muted-foreground">{t('events.detail.ship', 'Ship')}: </span>
              <span className="font-medium">{shipName}</span>
              {sailing?.cruise_line ? (
                <span className="text-muted-foreground"> · {sailing.cruise_line}</span>
              ) : null}
            </p>
          </div>
        )}
        {!event.venues && address && <p className="text-13 text-muted-foreground">{address}</p>}
        <div className="flex flex-wrap gap-2">
          {destination && (
            <Button variant="outline" size="sm" asChild>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination!)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Navigation2 size={14} className="mr-1.5" />
                {t('venues.detail.directions', 'Directions')}
              </a>
            </Button>
          )}
          {formatPhoneHref(event.venues?.phone) && (
            <Button variant="outline" size="sm" asChild>
              <a href={formatPhoneHref(event.venues?.phone) as string}>
                <Phone size={14} className="mr-1.5" />
                Call
              </a>
            </Button>
          )}
          <EntitySocialLinks links={event.social_links} size="sm" />
        </div>
      </div>

      {hasOrganizer && (
        <div className="flex flex-col gap-4">
          <h3 className="text-body-lg font-bold">{t('events.organizer', 'Organizer')}</h3>
          <div>
            {org ? (
              <>
                <LocalizedLink
                  to={`/venues/${org.slug || org.id}`}
                  className="font-medium hover:underline"
                >
                  {org.name}
                </LocalizedLink>
                {hasOrgLinks && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <EntitySocialLinks links={orgSocialLinks} size="sm" />
                    {contacts.map((s) => (
                      <Button key={s.label} variant="outline" size="sm" asChild>
                        <a href={s.href}>{s.label}</a>
                      </Button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <button
                  onClick={() => onOrganizerClick(event.organizer_name!)}
                  className="cursor-pointer border-0 bg-transparent p-0 text-left font-medium hover:underline"
                >
                  {event.organizer_name}
                </button>
                {event.organizer_contact && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {event.organizer_contact}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck size={13} aria-hidden="true" />
        {t('events.detail.reportHint', 'Something off-track? Report it under More options.')}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mobile sticky action bar                                            */
/* ------------------------------------------------------------------ */

function eventTripEntity(event: EventWithRelations) {
  return {
    type: 'event' as const,
    id: event.id,
    name: event.title,
    latitude: event.latitude ?? event.venues?.latitude ?? null,
    longitude: event.longitude ?? event.venues?.longitude ?? null,
    city_id: event.city_id,
    country_id: event.country_id,
    address: event.address ?? event.venues?.address ?? null,
    category: event.event_type,
    start_date: event.start_date,
    end_date: event.end_date,
    place_label: event.cities?.name ?? event.city ?? null,
  };
}
