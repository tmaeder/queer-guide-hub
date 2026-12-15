import { formatSailingDates } from '@/lib/cruise';

export const TOUR_TYPES = [
  'group_trip',
  'cruise',
  'day_tour',
  'private_trip',
  'travel_guide',
] as const;
export const TOUR_AUDIENCES = [
  'mixed',
  'gay_men',
  'women',
  'women_trans_nonbinary',
  'trans_nonbinary',
] as const;
export const TOUR_STATUSES = [
  'on_sale',
  'on_request',
  'waitlist',
  'sold_out',
  'announced',
] as const;
export const TOUR_PAGE_SIZE = 12;

export interface TourDeparture {
  id: string;
  event_id: string | null;
  event_slug: string | null;
  source_key: string;
  alternate_urls: string[];
  source_name: string;
  source_url: string;
  title: string;
  summary: string;
  destinations: string[];
  country_codes: string[];
  tour_type: (typeof TOUR_TYPES)[number];
  audience: (typeof TOUR_AUDIENCES)[number];
  starts_on: string | null;
  ends_on: string | null;
  announced_month: string | null;
  duration_days: number | null;
  price_from: number | null;
  currency: string | null;
  booking_status: (typeof TOUR_STATUSES)[number];
  checked_at: string;
  schedule_note: string;
  published: boolean;
}

export interface TourFilters {
  when: 'upcoming' | 'past';
  q: string;
  month: string;
  destination: string;
  operator: string;
  type: string;
  audience: string;
  length: string;
  available: boolean;
}

export const EMPTY_TOUR_FILTERS: TourFilters = {
  when: 'upcoming',
  q: '',
  month: '',
  destination: '',
  operator: '',
  type: '',
  audience: '',
  length: '',
  available: false,
};

export function parseTourFilters(params: URLSearchParams): TourFilters {
  const pick = (key: string, options: readonly string[]) => {
    const value = params.get(key) ?? '';
    return options.includes(value) ? value : '';
  };
  const month = params.get('month') ?? '';
  const past = params.get('when') === 'past';
  return {
    when: past ? 'past' : 'upcoming',
    q: (params.get('q') ?? '').slice(0, 160),
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : '',
    destination: (params.get('destination') ?? '').slice(0, 100),
    operator: (params.get('operator') ?? '').slice(0, 100),
    type: pick('type', TOUR_TYPES),
    audience: pick('audience', TOUR_AUDIENCES),
    length: pick('length', ['short', 'week', 'long']),
    available: !past && params.get('available') === '1',
  };
}

export function tourFiltersToParams(filters: TourFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'available') {
      if (value && filters.when !== 'past') params.set(key, '1');
    } else if (value && !(key === 'when' && value === 'upcoming')) params.set(key, String(value));
  }
  return params;
}

export function tourSchedule(tour: TourDeparture, locale: string): string | null {
  if (tour.starts_on) return formatSailingDates(tour.starts_on, tour.ends_on, locale);
  if (tour.announced_month) {
    return new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${tour.announced_month}-01T00:00:00Z`));
  }
  return null;
}

export function tourPrice(tour: TourDeparture, locale: string): string | null {
  if (tour.price_from == null || !tour.currency) return null;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: tour.currency,
    maximumFractionDigits: 0,
  }).format(tour.price_from);
}

export interface TourDestinationRisk {
  country: { id: string; name: string; slug: string | null; code: string };
  risk: import('@/lib/cruise').CruisePortRisk | null;
}

export interface TourList {
  destination_risks: TourDestinationRisk[];
  total: number;
  items: TourDeparture[];
  operators: string[];
  destinations: string[];
}
