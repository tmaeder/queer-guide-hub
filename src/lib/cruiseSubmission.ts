/**
 * Cruise submissions: what the public "add event" form collects when the event
 * type is Cruise, how it is checked, and the shape stored in
 * community_submissions.data.
 *
 * A cruise submission is NOT staged into the event pipeline (the pipeline
 * commits automatically and knows nothing about ships or itineraries). It is
 * stored with content_type 'cruise' and taken over by an admin through
 * accept_cruise_submission, which creates or completes the event and saves the
 * sailing and its ports in one transaction.
 */
import {
  CRUISE_CROWDS,
  CRUISE_REGIONS,
  CRUISE_SAILING_TYPES,
  type CruiseBookingStatus,
  type CruiseCrowd,
  type CruiseRegion,
  type CruiseSailingType,
} from '@/lib/cruise';

export const CRUISE_SUBMISSION_CONTENT_TYPE = 'cruise';

export const CRUISE_BOOKING_STATUSES: readonly CruiseBookingStatus[] = [
  'on_sale',
  'limited',
  'sold_out',
  'waitlist',
];
export const CRUISE_PRICE_INCLUDES = [
  'taxes',
  'port_fees',
  'gratuities',
  'drinks',
  'wifi',
] as const;
export const CRUISE_PORT_STATUSES = ['scheduled', 'cancelled', 'substituted'] as const;
export type CruisePortStatus = (typeof CRUISE_PORT_STATUSES)[number];

export interface CruiseSubmissionPort {
  key: string;
  day_number: string;
  /** 'YYYY-MM-DD' or '' */
  port_date: string;
  is_sea_day: boolean;
  /** Set when the port was picked from the city list. */
  city_id: string | null;
  city_name: string;
  country_name: string;
  /** True when the submitter typed a port we do not know; an admin resolves it. */
  unresolved: boolean;
  /** 'HH:MM' or '' */
  arrive_time: string;
  depart_time: string;
  is_overnight: boolean;
  status: CruisePortStatus;
  note: string;
}

export interface CruiseSubmissionDraft {
  organizer_id: string | null;
  organizer_name: string;
  organizer_website: string;
  ship_name: string;
  cruise_line: string;
  sailing_type: CruiseSailingType | '';
  crowd: CruiseCrowd | '';
  region: CruiseRegion | '';
  /** 'YYYY-MM-DD' */
  start_date: string;
  end_date: string;
  ports: CruiseSubmissionPort[];
  price_min: string;
  currency: string;
  price_includes: string[];
  booking_status: CruiseBookingStatus | '';
  ticket_url: string;
  works_for_operator: boolean;
  contact_email: string;
}

export const EMPTY_CRUISE_SUBMISSION: CruiseSubmissionDraft = {
  organizer_id: null,
  organizer_name: '',
  organizer_website: '',
  ship_name: '',
  cruise_line: '',
  sailing_type: '',
  crowd: '',
  region: '',
  start_date: '',
  end_date: '',
  ports: [],
  price_min: '',
  currency: 'USD',
  price_includes: [],
  booking_status: '',
  ticket_url: '',
  works_for_operator: false,
  contact_email: '',
};

/** The wizard steps that follow the shared "Basics" step. */
export const CRUISE_STEPS = [
  'cruise-sailing',
  'cruise-route',
  'cruise-booking',
  'cruise-contact',
] as const;
export type CruiseStep = (typeof CRUISE_STEPS)[number];

let portSeq = 0;
export const newCruisePortKey = () => `sp${++portSeq}`;

export function blankCruisePort(seaDay: boolean, day: number, date = ''): CruiseSubmissionPort {
  return {
    key: newCruisePortKey(),
    day_number: String(day),
    port_date: date,
    is_sea_day: seaDay,
    city_id: null,
    city_name: '',
    country_name: '',
    unresolved: false,
    arrive_time: '',
    depart_time: '',
    is_overnight: false,
    status: 'scheduled',
    note: '',
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Nights between two 'YYYY-MM-DD' dates, or null when either is missing or out of order. */
export function cruiseNights(start: string, end: string): number | null {
  if (!DATE_RE.test(start) || !DATE_RE.test(end)) return null;
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 86_400_000);
}

/** 'YYYY-MM-DD' plus n days. */
export function addDays(date: string, n: number): string {
  if (!DATE_RE.test(date)) return '';
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Field errors for one step, as i18n keys under contributeForm.cruise.errors.
 * The key of the map is the input id the error belongs to, so the form can
 * focus it.
 */
export type CruiseErrors = Record<string, string>;

export function validateCruiseStep(step: CruiseStep, d: CruiseSubmissionDraft): CruiseErrors {
  const e: CruiseErrors = {};
  if (step === 'cruise-sailing') {
    if (!d.organizer_id && !d.organizer_name.trim()) e['cruise-organizer'] = 'organizerRequired';
    if (d.organizer_website.trim() && !isHttpUrl(d.organizer_website.trim()))
      e['cruise-organizer-website'] = 'url';
    if (!d.ship_name.trim()) e['cruise-ship'] = 'shipRequired';
    if (!d.sailing_type || !CRUISE_SAILING_TYPES.includes(d.sailing_type))
      e['cruise-sailing-type'] = 'choose';
    if (!d.crowd || !CRUISE_CROWDS.includes(d.crowd)) e['cruise-crowd'] = 'choose';
    if (!d.region || !(CRUISE_REGIONS as readonly string[]).includes(d.region))
      e['cruise-region'] = 'choose';
    if (!DATE_RE.test(d.start_date)) e['cruise-start'] = 'dateRequired';
    if (!DATE_RE.test(d.end_date)) e['cruise-end'] = 'dateRequired';
    else if (DATE_RE.test(d.start_date) && cruiseNights(d.start_date, d.end_date) === null)
      e['cruise-end'] = 'endBeforeStart';
    else if ((cruiseNights(d.start_date, d.end_date) ?? 0) > 120) e['cruise-end'] = 'tooLong';
  }
  if (step === 'cruise-route') {
    const calls = d.ports.filter((p) => !p.is_sea_day);
    if (d.ports.length === 0 || calls.length === 0) e['cruise-ports'] = 'portsRequired';
    else if (d.ports[0].is_sea_day) e['cruise-ports'] = 'startsInPort';
    let lastDay = 0;
    d.ports.forEach((p) => {
      const id = `cruise-port-${p.key}`;
      if (!/^\d+$/.test(p.day_number) || Number(p.day_number) < 1) e[`${id}-day`] = 'dayNumber';
      else if (Number(p.day_number) < lastDay) e[`${id}-day`] = 'dayOrder';
      else lastDay = Number(p.day_number);
      if (p.port_date && !DATE_RE.test(p.port_date)) e[`${id}-date`] = 'dateFormat';
      else if (
        p.port_date &&
        DATE_RE.test(d.start_date) &&
        DATE_RE.test(d.end_date) &&
        (p.port_date < d.start_date || p.port_date > d.end_date)
      )
        e[`${id}-date`] = 'outsideSailing';
      if (!p.is_sea_day && !p.city_id && !p.city_name.trim()) e[`${id}-city`] = 'portCity';
      if (p.arrive_time && !TIME_RE.test(p.arrive_time)) e[`${id}-arrive`] = 'timeFormat';
      if (p.depart_time && !TIME_RE.test(p.depart_time)) e[`${id}-depart`] = 'timeFormat';
      if (p.note.length > 500) e[`${id}-note`] = 'noteLength';
    });
  }
  if (step === 'cruise-booking') {
    if (d.price_min.trim() && !/^\d+(\.\d{1,2})?$/.test(d.price_min.trim()))
      e['cruise-price'] = 'price';
    if (d.price_min.trim() && !/^[A-Z]{3}$/.test(d.currency)) e['cruise-currency'] = 'currency';
    if (!d.booking_status) e['cruise-booking-status'] = 'choose';
    if (!isHttpUrl(d.ticket_url.trim())) e['cruise-ticket-url'] = 'url';
  }
  if (step === 'cruise-contact') {
    if (d.contact_email.trim() && !EMAIL_RE.test(d.contact_email.trim()))
      e['cruise-contact-email'] = 'email';
    if (d.works_for_operator && !d.contact_email.trim())
      e['cruise-contact-email'] = 'emailForOperator';
  }
  return e;
}

export function validateCruiseSubmission(d: CruiseSubmissionDraft): CruiseErrors {
  return CRUISE_STEPS.reduce<CruiseErrors>(
    (all, step) => ({ ...all, ...validateCruiseStep(step, d) }),
    {},
  );
}

/** The basics step of the shared event form, as far as a cruise needs it. */
export interface CruiseBasics {
  title: string;
  description?: string;
  edition?: string;
}

/**
 * The jsonb stored in community_submissions.data. `title` and the event-level
 * keys sit at the top so the inbox list (triage_src_submissions reads
 * data->>'title') and the generic preview show something sensible; everything
 * cruise-specific lives under `cruise`.
 */
export function buildCruiseSubmissionData(basics: CruiseBasics, d: CruiseSubmissionDraft) {
  const nights = cruiseNights(d.start_date, d.end_date);
  const trim = (s: string) => s.trim();
  return {
    title: trim(basics.title),
    description: trim(basics.description ?? '') || null,
    edition: trim(basics.edition ?? '') || null,
    event_type: 'cruise',
    start_date: d.start_date,
    end_date: d.end_date,
    ticket_url: trim(d.ticket_url),
    price_min: d.price_min.trim() ? Number(d.price_min.trim()) : null,
    currency: d.price_min.trim() ? d.currency : null,
    cruise: {
      organizer: {
        organization_id: d.organizer_id,
        name: trim(d.organizer_name) || null,
        website: trim(d.organizer_website) || null,
      },
      sailing: {
        ship_name: trim(d.ship_name),
        cruise_line: trim(d.cruise_line) || null,
        sailing_type: d.sailing_type,
        crowd: d.crowd,
        region: d.region,
        nights,
        booking_status: d.booking_status,
        price_includes: d.price_includes,
      },
      ports: d.ports.map((p) => ({
        day_number: Number(p.day_number),
        port_date: p.port_date || null,
        is_sea_day: p.is_sea_day,
        city_id: p.is_sea_day ? null : p.city_id,
        city_name: p.is_sea_day ? null : trim(p.city_name) || null,
        country_name: p.is_sea_day ? null : trim(p.country_name) || null,
        arrive_time: p.is_sea_day ? null : p.arrive_time || null,
        depart_time: p.is_sea_day ? null : p.depart_time || null,
        is_overnight: !p.is_sea_day && p.is_overnight,
        status: p.status,
        note: trim(p.note) || null,
      })),
      contact: {
        works_for_operator: d.works_for_operator,
        email: trim(d.contact_email) || null,
      },
    },
  };
}

export type CruiseSubmissionData = ReturnType<typeof buildCruiseSubmissionData>;

/** Ports in a stored submission that still need a city picked by an admin. */
export function unresolvedPorts(data: CruiseSubmissionData): number[] {
  return data.cruise.ports.flatMap((p, i) => (!p.is_sea_day && !p.city_id ? [i] : []));
}

/** A port city an admin picked for a port the submitter could not find. */
export interface ResolvedPortCity {
  city_id: string;
  city_name: string;
  country_name: string;
}

/** What the reviewer decided in the take-over panel. */
export interface CruiseReviewChoice {
  /** null = create a new event; otherwise complete this existing event. */
  eventId: string | null;
  /** Port index -> city picked for an unresolved port. */
  resolved: Record<number, ResolvedPortCity>;
  /** The reviewer chose the target; a change request's default no longer applies. */
  touched?: boolean;
}

export const EMPTY_CRUISE_REVIEW_CHOICE: CruiseReviewChoice = { eventId: null, resolved: {} };

/** The submission payload with the reviewer's port picks applied. */
export function applyCruiseReviewChoice(
  data: CruiseSubmissionData,
  choice: CruiseReviewChoice,
): CruiseSubmissionData {
  return {
    ...data,
    cruise: {
      ...data.cruise,
      ports: data.cruise.ports.map((p, i) => {
        const pick = choice.resolved[i];
        if (p.is_sea_day || !pick) return p;
        return {
          ...p,
          city_id: pick.city_id,
          city_name: pick.city_name,
          country_name: pick.country_name,
        };
      }),
    },
  };
}

/** True when every port call has a city, i.e. accept_cruise_submission will not refuse it. */
export function cruiseReviewReady(data: CruiseSubmissionData, choice: CruiseReviewChoice): boolean {
  return unresolvedPorts(applyCruiseReviewChoice(data, choice)).length === 0;
}

/** A cruise an operator manages, as my_managed_cruises returns it. */
export interface ManagedCruise {
  event_id: string;
  claim_id: string;
  organization_id: string;
  organization_name: string;
  title: string;
  slug: string | null;
  start_date: string;
  end_date: string | null;
  description: string | null;
  ticket_url: string | null;
  price_min: number | null;
  currency: string | null;
  updated_at: string;
  ship_name: string | null;
  booking_status: CruiseBookingStatus;
  status_checked_at: string | null;
  price_includes: string[];
  change_pending: boolean;
}

/** Minimal shape of get_cruise_sailing that a change request starts from. */
export interface SailingForDraft {
  ship_name: string | null;
  cruise_line: string | null;
  sailing_type: CruiseSailingType;
  crowd: CruiseCrowd;
  region: string;
  booking_status: CruiseBookingStatus;
  price_includes: string[];
  ports: Array<{
    day_number: number;
    port_date: string | null;
    is_sea_day: boolean;
    arrive_time: string | null;
    depart_time: string | null;
    is_overnight: boolean;
    status: CruisePortStatus;
    note: string | null;
    city: { id: string; name: string } | null;
    country: { name: string } | null;
  }>;
}

/**
 * The submission draft for an operator's change request, prefilled with the
 * cruise as it is published now, so the operator only edits what changed.
 * Dates are the calendar day of the stored timestamps (the departure port's
 * day is what the form asks for).
 */
export function draftFromManagedCruise(
  cruise: ManagedCruise,
  sailing: SailingForDraft | null,
  contactEmail = '',
): CruiseSubmissionDraft {
  const day = (v: string | null) => (v ? v.slice(0, 10) : '');
  const time = (v: string | null) => (v ? v.slice(0, 5) : '');
  return {
    ...EMPTY_CRUISE_SUBMISSION,
    organizer_id: cruise.organization_id,
    organizer_name: cruise.organization_name,
    ship_name: sailing?.ship_name ?? cruise.ship_name ?? '',
    cruise_line: sailing?.cruise_line ?? '',
    sailing_type: sailing?.sailing_type ?? '',
    crowd: sailing?.crowd ?? '',
    region: ((CRUISE_REGIONS as readonly string[]).includes(sailing?.region ?? '')
      ? sailing?.region
      : '') as CruiseSubmissionDraft['region'],
    start_date: day(cruise.start_date),
    end_date: day(cruise.end_date),
    ports: (sailing?.ports ?? []).map((p) => ({
      key: newCruisePortKey(),
      day_number: String(p.day_number),
      port_date: p.port_date ?? '',
      is_sea_day: p.is_sea_day,
      city_id: p.city?.id ?? null,
      city_name: p.city?.name ?? '',
      country_name: p.country?.name ?? '',
      unresolved: false,
      arrive_time: time(p.arrive_time),
      depart_time: time(p.depart_time),
      is_overnight: p.is_overnight,
      status: p.status,
      note: p.note ?? '',
    })),
    price_min: cruise.price_min == null ? '' : String(cruise.price_min),
    currency: cruise.currency ?? 'USD',
    price_includes: sailing?.price_includes ?? cruise.price_includes,
    booking_status: sailing?.booking_status ?? cruise.booking_status,
    ticket_url: cruise.ticket_url ?? '',
    works_for_operator: true,
    contact_email: contactEmail,
  };
}

/** Keys request_cruise_change adds to an operator's change request. */
export interface CruiseChangeRequestMarks {
  change_request?: boolean;
  target_event_id?: string;
  owner_claim_id?: string;
}

/** The event a change request targets, or null for an ordinary submission. */
export function changeRequestTarget(data: CruiseSubmissionData | null): string | null {
  const marks = data as (CruiseSubmissionData & CruiseChangeRequestMarks) | null;
  return marks?.change_request === true && typeof marks.target_event_id === 'string'
    ? marks.target_event_id
    : null;
}

/**
 * A change request targets its own event until the reviewer picks something
 * else; an ordinary submission starts at "create new".
 */
export function effectiveCruiseChoice(
  data: CruiseSubmissionData | null,
  choice: CruiseReviewChoice,
): CruiseReviewChoice {
  if (choice.touched) return choice;
  const target = changeRequestTarget(data);
  return target ? { ...choice, eventId: target } : choice;
}
