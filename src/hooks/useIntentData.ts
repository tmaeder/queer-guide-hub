import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  fetchCountryCities,
  fetchTrendingCities,
  type PersonalizedCityRow,
} from '@/hooks/usePersonalizedCities';
import { useAuth } from '@/hooks/useAuth';
import { endsAtOrAfter } from '@/hooks/useEvents';
import { withLinkedCityNames, withLinkedVenueCityNames } from '@/hooks/withLinkedCityNames';
import { haversineKm } from '@/lib/lines/generateLine';

/**
 * Data layer for the Intent Router composite pages.
 *
 * Queries live here rather than in the page components because
 * `queerguide/no-supabase-from-in-pages` (eslint.config.js) restricts
 * `supabase.from()` to src/hooks.
 *
 * Every query below is shaped by measured corpus coverage, not by what the
 * schema permits — see the coverage notes on each hook. The recurring rule:
 * a column that is <5% populated may inform a badge, never a filter, because
 * filtering on it silently discards the other 95%.
 */

/**
 * The venue categories that actually mean "going out".
 *
 * `venues.category` is 59% the literal string 'other' (13,853 of 23,484), so an
 * unfiltered venue query is not a nightlife query. These six categories are
 * the rows that are.
 *
 * `cruising` is deliberately NOT here. A cruising ground is not a going-out
 * destination to be listed beside cafés and restaurants, and since
 * 20261110100000 every cruising venue is `safety_gated`, so an anonymous
 * visitor's query would drop them anyway — leaving the rail's counts and its
 * contents disagreeing depending on who was looking.
 */
export const NIGHTLIFE_CATEGORIES = [
  'bar',
  'club',
  'cafe',
  'restaurant',
  'sauna',
  'event-venue',
] as const;

export interface IntentVenue {
  id: string;
  name: string;
  slug: string | null;
  category: string | null;
  city: string | null;
  city_id?: string | null;
  country_id?: string | null;
  review_status?: string | null;
  gated_location_private?: boolean | null;
  description: string | null;
  /** `venues.images` is text[]; there is no `image_url` column on this table. */
  images: string[] | null;
  /**
   * Opening hours are present on 609 of 23,484 venues (2.6%). Null is the norm,
   * not a defect — render nothing rather than "hours unknown".
   */
  hours: unknown;
  /**
   * The rest is what VenueCard actually renders. `images` and `hours` were
   * already selected and then thrown away by the caller, which is why /going-out
   * was a text list while the card component sitting next to it could show a
   * photo, an open-now state and a verified badge from the same row.
   */
  state: string | null;
  /** Country text/code used to disambiguate city and state labels. */
  country?: string | null;
  tags: string[] | null;
  price_range: number | null;
  verified: boolean | null;
  closed_at: string | null;
  closure_status: string | null;
  safety_gated: boolean | null;
  logo_url: string | null;
  logo_on_ink: boolean | null;
}

/** Nightlife venues for a city, ranked by the site's own quality signal. */
/**
 * The visitor-chosen filters from the Interests section on /going-out.
 *
 * These columns are thinly populated, which is why nothing here applies them by
 * default (see the coverage rule above): they only narrow a list after someone
 * asks for exactly that, and the page offers "Clear filters" when the answer is
 * empty.
 */
export interface InterestFilters {
  /** Glossary tag slugs: features and kinks (`tags` on events and venues). */
  tags?: readonly string[];
  /** `target_groups` slugs. */
  targetGroups?: readonly string[];
  /** Accessibility amenity slugs (`accessibility_attributes`). */
  access?: readonly string[];
}

const sortedOrNull = (v?: readonly string[]) => (v?.length ? [...v].sort() : null);

/** Query-key form: order-insensitive, empty groups dropped. */
export function interestsKey(f?: InterestFilters) {
  return f ? [sortedOrNull(f.tags), sortedOrNull(f.targetGroups), sortedOrNull(f.access)] : null;
}

// Both the events and the venues builder expose `.overlaps` (returning the
// same builder), and the three column names exist on both tables.
function applyInterests<Q extends { overlaps: (col: string, v: string[]) => Q }>(
  q: Q,
  f?: InterestFilters,
): Q {
  let out = q;
  if (f?.tags?.length) out = out.overlaps('tags', [...f.tags]);
  if (f?.targetGroups?.length) out = out.overlaps('target_groups', [...f.targetGroups]);
  if (f?.access?.length) out = out.overlaps('accessibility_attributes', [...f.access]);
  return out;
}

export function useNightlifeVenues(
  cityId: string | null | undefined,
  limit = 12,
  categories: readonly string[] = NIGHTLIFE_CATEGORIES,
  enabled = true,
  interests?: InterestFilters,
) {
  const { user, loading } = useAuth();
  return useQuery({
    queryKey: [
      'intent-nightlife',
      user?.id ?? 'anon',
      cityId,
      limit,
      [...categories].sort(),
      interestsKey(interests),
    ],
    enabled: enabled && Boolean(cityId) && !loading,
    staleTime: 300_000,
    queryFn: async (): Promise<IntentVenue[]> => {
      const base = supabase
        .from('venues')
        .select(
          'id, name, slug, category, city, city_id, country_id, review_status, gated_location_private, state, country, description, images, hours, tags, price_range, verified, closed_at, closure_status, safety_gated, logo_url, logo_on_ink',
        )
        .eq('city_id', cityId!)
        .is('duplicate_of_id', null)
        // Archived venues have no public page; listing them is a dead link.
        .neq('review_status', 'archived')
        .in('category', [...categories]);
      const { data, error } = await applyInterests(base, interests)
        .order('quality_score', { ascending: false, nullsFirst: false })
        .limit(limit);
      if (error) throw error;
      return withLinkedVenueCityNames((data ?? []) as IntentVenue[]);
    },
  });
}

export interface IntentEvent {
  id: string;
  title: string;
  slug: string | null;
  start_date: string;
  city: string | null;
  city_id?: string | null;
  country_id?: string | null;
  is_public?: boolean | null;
  safety_gated?: boolean | null;
  gated_location_private?: boolean | null;
  images: string[] | null;
  timezone: string | null;
  date_precision?: string | null;
  age_restriction: string | null;
  liveness_status: string;
  /** Present on ~18% of events; render only when set. */
  venue_name?: string | null;
  event_type?: string | null;
  description?: string | null;
  tags?: string[] | null;
  is_free?: boolean | null;
  price_min?: number | null;
  price_max?: number | null;
  currency?: string | null;
}

/** Which rung of the fallback ladder produced the events we are showing. */
export type EventWindow =
  | 'tonight'
  | 'this-weekend'
  | 'next-7-days'
  | 'next-30-days'
  | 'anywhere'
  /** The visitor picked the dates; no widening happened. */
  | 'selected';

/** What useEventsWithFallback resolves to. Named so shared consumers (see
 *  components/intent/UpcomingEvents) do not restate the shape and drift. */
export interface EventsWithFallback {
  events: IntentEvent[];
  window: EventWindow;
}

const WINDOW_DAYS: Record<Exclude<EventWindow, 'anywhere' | 'selected'>, number> = {
  tonight: 1,
  'this-weekend': 3,
  'next-7-days': 7,
  'next-30-days': 30,
};

/**
 * Events for a city, widening the time window until something is found.
 *
 * There are 315 future events in the entire corpus — 18 within the next 7 days,
 * across 130 cities — so the median city has nothing on tonight. A fixed
 * "tonight" query would render an empty grid on almost every city page. This
 * returns the window it actually landed on so the UI can say so plainly, and
 * falls back to the soonest events anywhere rather than to nothing.
 */
export function useEventsWithFallback(
  cityId: string | null | undefined,
  limit = 6,
  eventTypes?: readonly string[],
  opts: InterestFilters & { range?: { start: Date; end: Date } | null } = {},
) {
  const { user, loading } = useAuth();
  const { range, ...interests } = opts;
  return useQuery({
    queryKey: [
      'intent-events-fallback',
      user?.id ?? 'anon',
      cityId,
      limit,
      eventTypes ?? null,
      range ? [range.start.toISOString(), range.end.toISOString()] : null,
      interestsKey(interests),
    ],
    enabled: !loading,
    staleTime: 300_000,
    queryFn: async (): Promise<EventsWithFallback> => {
      const now = new Date().toISOString();
      const upcoming = () => {
        const q = supabase
          .from('events')
          .select(
            'id, title, slug, start_date, city, city_id, country_id, is_public, safety_gated, gated_location_private, images, timezone, date_precision:enrichment_status->date_confirmation->>precision, age_restriction, liveness_status, venue_name, event_type, description, tags, is_free, price_min, price_max, currency',
          )
          .eq('status', 'active')
          .is('duplicate_of_id', null)
          .not('liveness_status', 'in', '(dead,cancelled,dead_link)')
          .gte('start_date', now)
          .order('start_date', { ascending: true })
          .limit(limit);
        const typed = eventTypes?.length ? q.in('event_type', [...eventTypes]) : q;
        return applyInterests(typed, interests);
      };

      // A date the visitor picked is answered as asked: that window, in their
      // city, with no widening to other dates or other cities.
      if (range) {
        const q = upcoming()
          .gte('start_date', range.start.toISOString())
          .lte('start_date', range.end.toISOString());
        const { data, error } = await (cityId ? q.eq('city_id', cityId) : q);
        if (error) throw error;
        return {
          events: await withLinkedCityNames((data ?? []) as IntentEvent[]),
          window: 'selected',
        };
      }

      if (cityId) {
        for (const w of ['tonight', 'this-weekend', 'next-7-days', 'next-30-days'] as const) {
          const until = new Date(Date.now() + WINDOW_DAYS[w] * 86_400_000).toISOString();
          const { data, error } = await upcoming().eq('city_id', cityId).lte('start_date', until);
          if (error) throw error;
          if (data && data.length > 0)
            return { events: await withLinkedCityNames(data as IntentEvent[]), window: w };
        }
      }

      // Nothing in this city in the next 30 days (the common case). Show the
      // soonest events anywhere instead of an empty state.
      const { data, error } = await upcoming();
      if (error) throw error;
      return {
        events: await withLinkedCityNames((data ?? []) as IntentEvent[]),
        window: 'anywhere',
      };
    },
  });
}

export interface HighlightEvent extends IntentEvent {
  end_date: string | null;
  city_id: string | null;
  country_id: string | null;
}

/** The event types a "highlight" is made of — the Pride & festivals group. */
export const HIGHLIGHT_EVENT_TYPES = ['pride', 'festival', 'fair'] as const;
const HIGHLIGHT_HORIZON_DAYS = 60;
const HIGHLIGHT_MAX_SPAN_DAYS = 45;
/** Countries too large for "same country" to mean nearby: highlights stay
 *  within this many km of the city. New York otherwise showed Seattle and LA,
 *  Vancouver showed Toronto, Sydney showed Perth. */
const HIGHLIGHT_RADIUS_KM: Record<string, number> = { US: 500, CA: 500, AU: 500 };

/**
 * Prides, festivals and fairs worth travelling for, in any city.
 *
 * Starts at the chosen date (or now) and always looks at least 60 days ahead,
 * because a festival is planned for, not decided on the night. An event that
 * has started but not ended still counts. Series collapse to their next date,
 * as on /events. The visitor's own city sorts first, then their country, then
 * everywhere else by date.
 */
export function useHighlightEvents({
  cityId,
  countryId,
  countryCode,
  range,
  limit = 12,
  interests,
}: {
  cityId: string | null | undefined;
  countryId: string | null | undefined;
  countryCode?: string | null;
  range?: { start: Date; end: Date } | null;
  limit?: number;
  interests?: InterestFilters;
}) {
  const { user, loading } = useAuth();
  const startMs = range?.start.getTime() ?? null;
  const endMs = range?.end.getTime() ?? null;
  const radiusKm = countryCode ? HIGHLIGHT_RADIUS_KM[countryCode.toUpperCase()] : undefined;
  // The radius list depends on the city; the country list does not.
  const radiusCityId = radiusKm && cityId ? cityId : null;
  return useQuery({
    queryKey: [
      'intent-highlights',
      user?.id ?? 'anon',
      countryId ?? null,
      radiusCityId,
      startMs,
      endMs,
      limit,
      interestsKey(interests),
    ],
    enabled: !loading,
    placeholderData: keepPreviousData,
    staleTime: 300_000,
    queryFn: async (): Promise<HighlightEvent[]> => {
      const start = new Date(startMs ?? Date.now());
      const horizon = start.getTime() + HIGHLIGHT_HORIZON_DAYS * 86_400_000;
      const end = new Date(Math.max(endMs ?? 0, horizon));
      const base = supabase
        .from('events')
        .select(
          'id, title, slug, start_date, end_date, city, city_id, country_id, is_public, safety_gated, gated_location_private, latitude, longitude, images, timezone, date_precision:enrichment_status->date_confirmation->>precision, age_restriction, liveness_status, venue_name, event_type, description, tags, is_free, price_min, price_max, currency',
        )
        .eq('status', 'active')
        .is('duplicate_of_id', null)
        .eq('series_next', true)
        .is('parent_event_id', null)
        .not('liveness_status', 'in', '(dead,cancelled,dead_link)')
        .in('event_type', [...HIGHLIGHT_EVENT_TYPES]);
      // Scoped to the visitor's country. One worldwide page re-ranked by city
      // filled Zürich's highlights with Miami, Bangkok and Provincetown.
      let scoped = countryId ? base.eq('country_id', countryId) : base;
      let center: { latitude: number; longitude: number } | null = null;
      if (radiusKm && radiusCityId) {
        const { data: c } = await supabase
          .from('cities')
          .select('latitude, longitude')
          .eq('id', radiusCityId)
          .maybeSingle();
        if (c?.latitude != null && c?.longitude != null) {
          center = { latitude: Number(c.latitude), longitude: Number(c.longitude) };
          // Bounding box in the query; the exact distance is checked below.
          const dLat = radiusKm / 111;
          const dLng = radiusKm / (111 * Math.cos((center.latitude * Math.PI) / 180));
          scoped = scoped
            .gte('latitude', center.latitude - dLat)
            .lte('latitude', center.latitude + dLat)
            .gte('longitude', center.longitude - dLng)
            .lte('longitude', center.longitude + dLng);
        }
      }
      const { data, error } = await applyInterests(scoped, interests)
        .lte('start_date', end.toISOString())
        .or(endsAtOrAfter(start.toISOString()))
        .order('start_date', { ascending: true })
        .limit(40);
      if (error) throw error;
      // A "festival" running for months is a listing artefact (one source
      // dates a club's whole season), not a weekend to plan a trip around.
      const rows = (
        (data ?? []) as (HighlightEvent & {
          latitude: number | null;
          longitude: number | null;
        })[]
      ).filter(
        (e) =>
          (!e.end_date ||
            new Date(e.end_date).getTime() - new Date(e.start_date).getTime() <=
              HIGHLIGHT_MAX_SPAN_DAYS * 86_400_000) &&
          (!center ||
            (e.latitude != null &&
              e.longitude != null &&
              haversineKm(center, {
                latitude: Number(e.latitude),
                longitude: Number(e.longitude),
              }) <= radiusKm!)),
      );
      return withLinkedCityNames(rows);
    },
    // Ranking reads the current city, which is deliberately not in the key:
    // the country list is the same for every city in it.
    select: (rows) => sortHighlights(rows, cityId, countryId).slice(0, limit),
  });
}

/** Own city, then own country, then the rest; date order inside each. */
export function sortHighlights<T extends { city_id: string | null; country_id: string | null }>(
  rows: T[],
  cityId: string | null | undefined,
  countryId: string | null | undefined,
): T[] {
  const rank = (r: T) =>
    cityId && r.city_id === cityId ? 0 : countryId && r.country_id === countryId ? 1 : 2;
  // Array sort is stable, so the date order from the query survives.
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

export interface MeetSpace {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  imageUrl: string | null;
  /** 'venue' rows link to /venues/:slug, 'village' rows to /place/:slug. */
  kind: 'venue' | 'village';
}

/** Which rung of the fallback ladder produced the spaces we are showing. */
export type MeetScope = 'city' | 'country' | 'none';

/**
 * Places whose whole purpose is meeting people: community centres and the
 * queer villages/neighbourhoods that anchor a scene.
 *
 * Coverage is narrow but real: 175 venues carry `category = 'community_center'`
 * (171 with a city, across 120 cities) and 190 `queer_villages` rows all carry
 * both a city and a country, across 104 cities. So a given city usually has
 * neither, and the ladder falls back to the country.
 *
 * There is deliberately **no global rung**. Events widen to "soonest anywhere"
 * because a festival worth travelling to is still useful; a community centre
 * 5,000 km away is not. When the country rung is empty this returns nothing and
 * the page falls through to its "Elsewhere" cities section instead.
 */
export function useMeetSpaces(
  cityId: string | null | undefined,
  countryCode: string | null | undefined,
  limit = 8,
) {
  const { user, loading } = useAuth();
  return useQuery({
    queryKey: ['intent-meet-spaces', user?.id ?? 'anon', cityId, countryCode, limit],
    enabled: !loading,
    staleTime: 300_000,
    queryFn: async (): Promise<{ spaces: MeetSpace[]; scope: MeetScope }> => {
      const venueCols = 'id, name, slug, description, images';
      const villageCols = 'id, name, slug, description, image_url';

      const collect = async (
        column: 'city_id' | 'country_id',
        value: string,
      ): Promise<MeetSpace[]> => {
        const [venues, villages] = await Promise.all([
          supabase
            .from('venues')
            .select(venueCols)
            .eq('category', 'community_center')
            .neq('review_status', 'archived')
            .is('closed_at', null)
            .is('closed_on', null)
            .eq(column, value)
            .is('duplicate_of_id', null)
            .order('quality_score', { ascending: false, nullsFirst: false })
            .limit(limit),
          supabase
            .from('queer_villages')
            .select(villageCols)
            .eq(column, value)
            .is('duplicate_of_id', null)
            .order('trust_score', { ascending: false, nullsFirst: false })
            .limit(limit),
        ]);
        if (venues.error) throw venues.error;
        if (villages.error) throw villages.error;
        return [
          ...(villages.data ?? []).map(({ image_url, ...v }): MeetSpace => ({
            ...v,
            imageUrl: image_url,
            kind: 'village',
          })),
          ...(venues.data ?? []).map(({ images, ...v }): MeetSpace => ({
            ...v,
            imageUrl: images?.[0] ?? null,
            kind: 'venue',
          })),
        ].slice(0, limit);
      };

      if (cityId) {
        const spaces = await collect('city_id', cityId);
        if (spaces.length > 0) return { spaces, scope: 'city' };
      }

      if (countryCode) {
        // Resolve the country id the same way useIntentLocation does; both
        // venues and queer_villages key on country_id, not on the ISO code.
        const { data: country } = await supabase
          .from('countries')
          .select('id')
          .ilike('code', countryCode)
          .maybeSingle();
        if (country?.id) {
          const spaces = await collect('country_id', country.id as string);
          if (spaces.length > 0) return { spaces, scope: 'country' };
        }
      }

      return { spaces: [], scope: 'none' };
    },
  });
}

export interface LocalGroup {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  member_count: number | null;
  tags: string[] | null;
}

/**
 * Public community groups, most-joined first.
 *
 * **Deliberately not city-scoped.** `community_groups.city` is populated on 0 of
 * the 11 rows, so filtering on it would return an empty list in every city on
 * the site — the "a sparsely populated column may inform a badge, never a
 * filter" rule at the top of this file, in its most extreme form. When the
 * column starts being written, add a city rung here and not before.
 */
export function useLocalGroups(limit = 6) {
  return useQuery({
    queryKey: ['intent-local-groups', limit],
    staleTime: 300_000,
    queryFn: async (): Promise<LocalGroup[]> => {
      const { data, error } = await supabase
        .from('community_groups')
        .select('id, name, description, image_url, member_count, tags')
        .eq('is_private', false)
        .is('duplicate_of_id', null)
        .order('member_count', { ascending: false, nullsFirst: false })
        .order('last_activity_at', { ascending: false, nullsFirst: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as LocalGroup[];
    },
  });
}

export interface RightsCountry {
  id: string;
  name: string;
  slug: string | null;
  code: string | null;
  equality_score: number | null;
  /** jsonb — shaped for the helpers in src/utils/equalityScore.ts. */
  lgbti_criminalization: Record<string, unknown> | null;
  lgbti_same_sex_unions: Record<string, unknown> | null;
}

/**
 * Every country, with its legal status.
 *
 * This is the best-covered dataset on the site: 250 of 250 countries carry
 * `lgbti_criminalization` and 239 carry an `equality_score`. It is fetched
 * directly rather than through the search proxy because `search_hybrid` has no
 * numeric-range filter, so "equality_score < 40" is not expressible there.
 * `useTripSafety` already sets this precedent.
 */
/**
 * `lgbti_criminalization` minus its `enforcement` key, as PostgREST JSON-path
 * selects. `enforcement` is ILGA free text: 1.13 MB of the column's 1.2 MB over
 * 250 rows, read by no list view, and the reason the all-countries fetch was
 * 486 KB gzipped (16.6 KB without it). Every other key is kept, so the helpers
 * in src/utils/equalityScore.ts see the same object. `withCriminalization`
 * reassembles it.
 */
export const CRIMINALIZATION_LIST_COLUMNS =
  'crim_legal:lgbti_criminalization->legal, crim_penalty:lgbti_criminalization->penalty, crim_death_penalty:lgbti_criminalization->death_penalty, crim_max_prison:lgbti_criminalization->max_prison, crim_max_prison_years:lgbti_criminalization->max_prison_years, crim_fine:lgbti_criminalization->fine, crim_has_fine:lgbti_criminalization->has_fine, crim_other:lgbti_criminalization->other, crim_other_punishment:lgbti_criminalization->other_punishment, crim_illegal_since:lgbti_criminalization->illegal_since, crim_decrim_year_1:lgbti_criminalization->decrim_year_1, crim_decrim_year_2:lgbti_criminalization->decrim_year_2, crim_basis:lgbti_criminalization->basis, crim_source:lgbti_criminalization->source, crim_de_facto_authority:lgbti_criminalization->de_facto_authority, crim_disputed:lgbti_criminalization->disputed' as const;

const CRIM_PREFIX = 'crim_';

/** Folds the `crim_*` JSON-path columns back into `lgbti_criminalization`. */
export function withCriminalization<T>(rows: Record<string, unknown>[] | null): T[] {
  return (rows ?? []).map((row) => {
    const out: Record<string, unknown> = {};
    let crim: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(row)) {
      if (!k.startsWith(CRIM_PREFIX)) {
        out[k] = v;
        continue;
      }
      if (v === null || v === undefined) continue;
      (crim ??= {})[k.slice(CRIM_PREFIX.length)] = v;
    }
    if (crim || !('lgbti_criminalization' in out)) out.lgbti_criminalization = crim;
    return out as T;
  });
}

/**
 * `id, name, slug, code, equality_score` plus every column named by
 * RIGHT_TOPICS.
 *
 * Written out rather than derived from the catalog on purpose. Importing
 * rightsCatalog here pulled its 14 lucide icon modules into useIntentData,
 * which every intent page imports — it slowed the full-router test render from
 * 12.5s to 20.2s and tipped cmsPageRouting over its 15s timeout. A data hook
 * should not depend on a module that exists to carry icons.
 *
 * The guarantee that this list stays complete moved to a test
 * (src/lib/rights/__tests__/rightsColumns.test.ts), which fails if a topic is
 * added to the catalog without being added here. Same protection, no import.
 */
// One `as const` literal, NOT [...].join(', '). PostgREST's typegen resolves
// columns from the literal type of the select string; building it at runtime
// widens it to `string`, inference collapses to GenericStringError[] and the
// row cast below becomes a TS2352. Caught by the typecheck ratchet.
export const RIGHTS_SELECT_COLUMNS =
  `id, name, slug, code, equality_score, ${CRIMINALIZATION_LIST_COLUMNS}, lgbti_expression_restrictions, lgbti_association_restrictions, lgbti_constitutional_protection, lgbti_employment_protection, lgbti_housing_protection, lgbti_education_protection, lgbti_health_protection, lgbti_goods_services_protection, lgbti_bullying_protection, lgbti_hate_crime_law, lgbti_incitement_prohibition, lgbti_same_sex_unions, lgbti_adoption_rights, lgbti_gender_recognition, lgbti_conversion_therapy_regulation, lgbti_intersex_protection` as const;

/**
 * The NARROW fetch: what /travel and /tags/rights-by-country/sources actually read.
 *
 * /travel uses this only to locate the visitor's country, count criminalising
 * ones and show a total — three fields. It must not pay for the 22-column
 * payload the /tags/rights-by-country summary needs; widening the shared hook made a
 * high-traffic entry page download 250 rows of jsonb protection matrices to
 * render a number.
 */
export function useAllCountriesRights() {
  return useQuery({
    queryKey: ['intent-rights-countries', 'core'],
    staleTime: 600_000,
    queryFn: async (): Promise<RightsCountry[]> => {
      const { data, error } = await supabase
        .from('countries')
        .select(
          `id, name, slug, code, equality_score, ${CRIMINALIZATION_LIST_COLUMNS}, lgbti_same_sex_unions`,
        )
        .order('name', { ascending: true });
      if (error) throw error;
      return withCriminalization<RightsCountry>(data as unknown as Record<string, unknown>[]);
    },
  });
}

/**
 * The WIDE fetch: every column RIGHT_TOPICS names, for the /tags/rights-by-country per-right
 * summary. Separate query key, so the two are cached independently and no
 * other page inherits the cost.
 */
export function useAllCountriesRightsFull() {
  return useQuery({
    queryKey: ['intent-rights-countries', 'full'],
    staleTime: 600_000,
    queryFn: async (): Promise<RightsCountry[]> => {
      const { data, error } = await supabase
        .from('countries')
        // Written out rather than derived from RIGHT_TOPICS — importing the
        // catalog here dragged its lucide icons into every intent page.
        // rightsColumns.test.ts is what stops the two drifting.
        .select(RIGHTS_SELECT_COLUMNS)
        .order('name', { ascending: true });
      if (error) throw error;
      return withCriminalization<RightsCountry>(data as unknown as Record<string, unknown>[]);
    },
  });
}

/**
 * The TRANS fetch: the wide rights payload plus the one TGEU column we store.
 *
 * A third select literal rather than widening RIGHTS_SELECT_COLUMNS, following
 * the same reasoning as the narrow/wide split above: /tags/rights-by-country and /travel would
 * otherwise download another jsonb column on 250 rows to render pages that
 * never read it. Its own query key keeps the caches independent.
 *
 * There is no Trans Rights Index column here on purpose — that axis is an
 * attributed outbound link, never a local copy. See src/lib/rights/transSafety.ts.
 *
 * The four demographic scalars are here and NOT on the shared literal for the
 * same reason. They exist to answer one question this page asks and no other
 * does: how many PEOPLE does a law govern, as against how many countries.
 * 15 countries require sterilisation — 6% of the world's countries, and 41%
 * of its people. A country count cannot show that.
 */
export const TRANS_RIGHTS_SELECT_COLUMNS =
  `${RIGHTS_SELECT_COLUMNS}, trans_violence_documented, population, human_development_index, gdp_per_capita_usd, continent_id` as const;

export interface TransRightsCountry extends RightsCountry {
  /**
   * Fetched by RIGHTS_SELECT_COLUMNS but not declared on `RightsCountry`, which
   * names only the columns /travel reads. Declared here because this page reads
   * the recognition requirements field by field rather than through the verdict.
   */
  lgbti_gender_recognition: Record<string, unknown> | null;
  /** TGEU Trans Murder Monitoring aggregates. `{}` means no recorded case. */
  trans_violence_documented: Record<string, unknown> | null;
  /**
   * Non-null on all 250 rows as measured 2026-09-01 (world 8,218,889,254), but
   * typed nullable and summed as 0 rather than dropped: a row silently missing
   * from a denominator is how a "share of humanity" figure starts lying.
   */
  population: number | null;
  /**
   * Used ONLY as a counter-example, never as a ramp. Recognition does correlate
   * with development (self-ID mean HDI 0.877 vs 0.722), which is exactly why
   * the page names Singapore (0.925), Japan (0.903), South Korea (0.901),
   * Montenegro (0.832) and Romania (0.802) — all of which demand sterilisation.
   * Plotting HDI against rights would draw the ramp and invite the reader to
   * conclude wealth causes recognition.
   */
  human_development_index: number | null;
  gdp_per_capita_usd: number | null;
  continent_id: string | null;
}

export function useAllCountriesTransRights() {
  return useQuery({
    queryKey: ['intent-rights-countries', 'trans'],
    staleTime: 600_000,
    queryFn: async (): Promise<TransRightsCountry[]> => {
      const { data, error } = await supabase
        .from('countries')
        .select(TRANS_RIGHTS_SELECT_COLUMNS)
        .order('name', { ascending: true });
      if (error) throw error;
      return withCriminalization<TransRightsCountry>(data as unknown as Record<string, unknown>[]);
    },
  });
}

/**
 * Cities worth recommending as destinations.
 *
 * Deliberately delegates to the existing `fetchTrendingCities`, which leads with
 * an editorial whitelist. There is no denormalised venue count on `cities`, and
 * only 71 of the 2,230 cities that have any venue have 50 or more — so a naive
 * "cities that have venues" ranking would present cities with three listings as
 * nightlife destinations.
 */
export function useDestinationCities(
  limit = 8,
  scope: { excludeCityId?: string | null; countryId?: string | null } = {},
) {
  const { excludeCityId = null, countryId = null } = scope;
  return useQuery({
    queryKey: ['intent-destination-cities', limit, excludeCityId, countryId],
    staleTime: 600_000,
    queryFn: async () => {
      // Visitor's own country first, then the global set — never the city the
      // page is already about.
      const local = countryId ? await fetchCountryCities(countryId, limit + 1) : [];
      const global = await fetchTrendingCities(200_000, limit + 1);
      const seen = new Set<string>(excludeCityId ? [excludeCityId] : []);
      const out: PersonalizedCityRow[] = [];
      for (const c of [...local, ...global]) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        out.push(c);
        if (out.length >= limit) break;
      }
      return out;
    },
  });
}
