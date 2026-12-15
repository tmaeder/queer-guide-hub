import type { TourImageMetadata } from './tours';

// Cruise sailing shapes returned by get_cruise_sailing / list_cruises
// (migration 99991796890223_cruise_sailings) and the pure helpers the
// itinerary UI needs. No React and no Supabase here, so it is unit-testable.

export type DeathPenaltyRisk = 'confirmed' | 'possible' | 'none';

export interface CruisePortRisk {
  /** location_is_high_risk(): the safety-layer gate predicate. */
  high_risk: boolean;
  criminalized: boolean;
  death_penalty: DeathPenaltyRisk;
}

export interface CruisePort {
  seq: number;
  day_number: number;
  port_date: string | null;
  is_sea_day: boolean;
  arrive_time: string | null;
  depart_time: string | null;
  is_overnight: boolean;
  status: 'scheduled' | 'cancelled' | 'substituted';
  note: string | null;
  /** Translations of `note` keyed by locale (cruise_note_translations); English is `note`. */
  note_i18n?: Record<string, string> | null;
  city: {
    id: string;
    name: string;
    slug: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null;
  country: { id: string; name: string; code: string | null; slug: string | null } | null;
  risk: CruisePortRisk | null;
}

export type CruiseSailingType =
  'full_charter' | 'hosted_group' | 'river_charter' | 'river_group' | 'small_ship';

export type CruiseCrowd = 'mostly_men' | 'women' | 'bears' | 'mixed' | 'families' | 'mature_men';

export type CruiseBookingStatus = 'on_sale' | 'limited' | 'sold_out' | 'waitlist';

export interface CruiseSailing {
  event_id: string;
  ship_name: string | null;
  cruise_line: string | null;
  sailing_type: CruiseSailingType;
  crowd: CruiseCrowd;
  nights: number | null;
  region: string;
  booking_status: CruiseBookingStatus;
  status_checked_at: string | null;
  price_includes: string[];
  organization: { id: string; name: string; slug: string | null } | null;
  return_city: { id: string; name: string; slug: string | null } | null;
  ports: CruisePort[];
  /**
   * The same trip's other upcoming departures, oldest first. Absent on a
   * backend that does not return it yet, which reads as none.
   */
  other_departures?: CruiseDeparture[];
}

export type PortRiskKind = 'death_confirmed' | 'death_possible' | 'criminalized';

export interface PortCountryWarning {
  kind: PortRiskKind;
  country: NonNullable<CruisePort['country']>;
  ports: string[];
}

/** The legal risk of one port, or null when there is none to warn about. */
export function portRiskKind(risk: CruisePortRisk | null): PortRiskKind | null {
  if (!risk) return null;
  // confirmed and possible stay distinct: one states a fact, the other says
  // the penalty cannot be ruled out (CLAUDE.md, Safety Notes composer).
  if (risk.death_penalty === 'confirmed') return 'death_confirmed';
  if (risk.death_penalty === 'possible') return 'death_possible';
  if (risk.criminalized || risk.high_risk) return 'criminalized';
  return null;
}

const KIND_ORDER: Record<PortRiskKind, number> = {
  death_confirmed: 0,
  death_possible: 1,
  criminalized: 2,
};

/**
 * One warning per country, worst first. Sea days and cancelled calls are
 * skipped: the ship does not stop there. A substituted call still counts,
 * because the replacement port is the one listed.
 */
export function portCountryWarnings(ports: CruisePort[]): PortCountryWarning[] {
  const byCountry = new Map<string, PortCountryWarning>();
  for (const p of ports) {
    if (p.is_sea_day || p.status === 'cancelled' || !p.country) continue;
    const kind = portRiskKind(p.risk);
    if (!kind) continue;
    const existing = byCountry.get(p.country.id);
    const name = p.city?.name;
    if (existing) {
      if (name && !existing.ports.includes(name)) existing.ports.push(name);
    } else {
      byCountry.set(p.country.id, { kind, country: p.country, ports: name ? [name] : [] });
    }
  }
  return [...byCountry.values()].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.country.name.localeCompare(b.country.name),
  );
}

/** "08:00" from a Postgres time value like "08:00:00". */
/** The port note in the reader's language, or the English original. */
export function localizedPortNote(
  port: Pick<CruisePort, 'note' | 'note_i18n'>,
  language: string,
): string | null {
  if (!port.note) return null;
  const base = (language || 'en').toLowerCase().split(/[-_]/)[0];
  return port.note_i18n?.[base]?.trim() || port.note;
}

export function formatPortTime(value: string | null): string | null {
  if (!value) return null;
  const m = /^(\d{2}):(\d{2})/.exec(value);
  return m ? `${m[1]}:${m[2]}` : null;
}

/** Port names in calling order, cancelled calls and sea days left out. */
export function routeSummary(ports: CruisePort[]): string[] {
  return ports
    .filter((p) => !p.is_sea_day && p.status !== 'cancelled' && p.city)
    .map((p) => p.city!.name);
}

/** True when the booking status is older than `days` and should say so. */
export function isStatusStale(checkedAt: string | null, now: Date, days = 30): boolean {
  if (!checkedAt) return true;
  const t = Date.parse(checkedAt);
  if (Number.isNaN(t)) return true;
  return now.getTime() - t > days * 24 * 60 * 60 * 1000;
}

// ---------------------------------------------------------------- list

export const CRUISE_REGIONS = [
  'caribbean',
  'mexico_central_america',
  'south_america',
  'north_america',
  'alaska',
  'northern_europe',
  'mediterranean',
  'river_europe',
  'river_other',
  'asia',
  'australia_new_zealand',
  'south_pacific',
  'africa_middle_east',
  'antarctica',
  'transoceanic',
  'other',
] as const;
export type CruiseRegion = (typeof CRUISE_REGIONS)[number];

export const CRUISE_SAILING_TYPES: readonly CruiseSailingType[] = [
  'full_charter',
  'hosted_group',
  'river_charter',
  'river_group',
  'small_ship',
];

export const CRUISE_CROWDS: readonly CruiseCrowd[] = [
  'mostly_men',
  'women',
  'bears',
  'mixed',
  'families',
  'mature_men',
];

export const CRUISE_LENGTHS = ['short', 'week', 'long'] as const;
export type CruiseLength = (typeof CRUISE_LENGTHS)[number];

const LENGTH_NIGHTS: Record<CruiseLength, [number | null, number | null]> = {
  short: [null, 5],
  week: [6, 10],
  long: [11, null],
};

export const CRUISE_WHEN = ['upcoming', 'past'] as const;
export type CruiseWhen = (typeof CRUISE_WHEN)[number];

/** Longest free-text query sent to list_cruises (the RPC caps it too). */
export const CRUISE_QUERY_MAX = 100;

export interface CruiseListFilters {
  /** Upcoming sailings, or the archive of sailings that have ended. */
  when: CruiseWhen;
  /** Free text: title, ship, cruise line, operator or port. */
  q: string | null;
  /** 'YYYY-MM': sailings that start in that month. */
  month: string | null;
  region: CruiseRegion | null;
  type: CruiseSailingType | null;
  crowd: CruiseCrowd | null;
  length: CruiseLength | null;
  hideSoldOut: boolean;
}

export const EMPTY_CRUISE_FILTERS: CruiseListFilters = {
  when: 'upcoming',
  q: null,
  month: null,
  region: null,
  type: null,
  crowd: null,
  length: null,
  hideSoldOut: false,
};

const pick = <T extends string>(allowed: readonly T[], v: string | null): T | null =>
  v && (allowed as readonly string[]).includes(v) ? (v as T) : null;

/** Read filters from the URL, dropping anything off-vocabulary. */
export function parseCruiseFilters(params: URLSearchParams): CruiseListFilters {
  const month = params.get('month');
  const q = (params.get('q') ?? '').trim().slice(0, CRUISE_QUERY_MAX);
  return {
    when: params.get('when') === 'past' ? 'past' : 'upcoming',
    q: q || null,
    month: month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null,
    region: pick(CRUISE_REGIONS, params.get('region')),
    type: pick(CRUISE_SAILING_TYPES, params.get('type')),
    crowd: pick(CRUISE_CROWDS, params.get('crowd')),
    length: pick(CRUISE_LENGTHS, params.get('length')),
    // Booking status means nothing for a sailing that has ended.
    hideSoldOut: params.get('when') !== 'past' && params.get('available') === '1',
  };
}

export function cruiseFiltersToParams(f: CruiseListFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.when === 'past') p.set('when', 'past');
  if (f.q) p.set('q', f.q);
  if (f.month) p.set('month', f.month);
  if (f.region) p.set('region', f.region);
  if (f.type) p.set('type', f.type);
  if (f.crowd) p.set('crowd', f.crowd);
  if (f.length) p.set('length', f.length);
  if (f.hideSoldOut && f.when !== 'past') p.set('available', '1');
  return p;
}

/**
 * Arguments for the list_cruises RPC. `today` is 'YYYY-MM-DD'.
 * Upcoming: sailings that have not ended, oldest first. Past: sailings that
 * ended before today, newest first (the RPC sorts on p_past).
 */
/**
 * Sailings per request. list_cruises costs roughly 70 ms per sailing and anon
 * calls are cut off at 3 s, so a 60-sailing page timed out once the 2027/28
 * imports landed; 12 per page stays well inside the limit.
 */
export const CRUISE_PAGE_SIZE = 12;

export function cruiseListArgs(
  f: CruiseListFilters,
  today: string,
  limit = CRUISE_PAGE_SIZE,
  offset = 0,
) {
  const past = f.when === 'past';
  let from: string | null = past ? null : today;
  let to: string | null = null;
  if (f.month) {
    const [y, m] = f.month.split('-').map(Number);
    const first = `${f.month}-01`;
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    from = past ? first : first > today ? first : today;
    to = last;
  }
  const [minN, maxN] = f.length ? LENGTH_NIGHTS[f.length] : [null, null];
  const q = f.q?.trim().slice(0, CRUISE_QUERY_MAX) || null;
  return {
    p_from: from,
    p_to: to,
    p_region: f.region,
    p_sailing_type: f.type,
    p_crowd: f.crowd,
    p_min_nights: minN,
    p_max_nights: maxN,
    p_hide_sold_out: past ? false : f.hideSoldOut,
    p_limit: limit,
    p_offset: offset,
    // Sent only when used: PostgREST rejects a named argument the deployed
    // function does not have, so the plain upcoming list keeps working even
    // if this bundle reaches users before the migration that adds them.
    ...(past ? { p_past: true } : {}),
    ...(q ? { p_q: q } : {}),
  };
}

/** The next `count` months as 'YYYY-MM', starting with the month of `now`. */
export function upcomingMonths(now: Date, count = 18): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** The last `count` months as 'YYYY-MM', newest first, ending with the month of `now`. */
export function pastMonths(now: Date, count = 36): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** True when a sailing ended before `today` ('YYYY-MM-DD'). */
export function isSailingPast(
  s: { start_date: string; end_date: string | null },
  today: string,
): boolean {
  return (s.end_date ?? s.start_date).slice(0, 10) < today;
}

export interface CruiseListItem {
  event_id: string;
  slug: string;
  title: string;
  start_date: string;
  end_date: string | null;
  price_min: number | null;
  currency: string | null;
  ticket_url: string | null;
  image: string | null;
  image_metadata?: TourImageMetadata | null;
  ship_name: string | null;
  cruise_line: string | null;
  sailing_type: CruiseSailingType;
  crowd: CruiseCrowd;
  nights: number | null;
  region: CruiseRegion;
  booking_status: CruiseBookingStatus;
  status_checked_at: string | null;
  organization: { id: string; name: string; slug: string | null } | null;
  departure_city: string | null;
  return_city: string | null;
  route: string[];
  high_risk_ports: number;
  /**
   * The same trip's other departures that pass the same filters, oldest
   * first. list_cruises returns one item per trip; absent on a backend that
   * does not group yet, which reads as none.
   */
  more_dates?: CruiseDeparture[];
}

/** Another departure of a listed trip. */
export interface CruiseDeparture {
  slug: string;
  start_date: string;
  end_date: string | null;
  booking_status: CruiseBookingStatus;
}

export interface CruiseList {
  total: number;
  items: CruiseListItem[];
}

/** Port coordinates in calling order, for the route line. */
export function routeCoordinates(ports: CruisePort[]): [number, number][] {
  return ports
    .filter(
      (p) =>
        !p.is_sea_day &&
        p.status !== 'cancelled' &&
        p.city?.latitude != null &&
        p.city?.longitude != null,
    )
    .map((p) => [Number(p.city!.longitude), Number(p.city!.latitude)]);
}

/** "14 – 21 Feb 2027" in the reader's locale; dates are calendar days. */
export function formatSailingDates(start: string, end: string | null, locale: string): string {
  const fmt = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const s = new Date(start);
  if (!end) return fmt.format(s);
  const e = new Date(end);
  return fmt.formatRange ? fmt.formatRange(s, e) : `${fmt.format(s)} – ${fmt.format(e)}`;
}
