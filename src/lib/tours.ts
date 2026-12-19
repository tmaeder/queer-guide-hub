import { formatSailingDates } from '@/lib/cruise';

export const TOUR_TYPES = [
  'group_trip',
  'cruise',
  'day_tour',
  'private_trip',
  'travel_guide',
  'retreat',
] as const;
/** Tour types listed on the Tours page; retreats have their own section. */
export const TOUR_PAGE_TYPES = TOUR_TYPES.filter((type) => type !== 'retreat');
export type TourSection = 'tours' | 'retreats';

/** The section a departure belongs to, and its catalogue path. */
export function tourSection(tour: Pick<TourDeparture, 'tour_type'>): TourSection {
  return tour.tour_type === 'retreat' ? 'retreats' : 'tours';
}
export function tourSectionPath(section: TourSection): string {
  return section === 'retreats' ? '/events/retreats' : '/events/tours';
}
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

export interface TourImageMetadata {
  kind?: 'trip' | 'destination';
  alt?: string;
  credit?: string;
  source_url?: string;
  license?: string | null;
  license_url?: string | null;
  location_name?: string;
}

export interface TourDeparture {
  id: string;
  event_id: string | null;
  event_slug: string | null;
  source_key: string;
  alternate_urls: string[];
  source_name: string;
  source_url: string;
  title: string;
  title_i18n?: Record<string, string> | null;
  summary: string;
  description?: string | null;
  description_i18n?: Record<string, string> | null;
  image_url?: string | null;
  image_metadata?: TourImageMetadata | null;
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

export function tourPrice(
  tour: TourDeparture,
  locale: string,
  displayCurrency = tour.currency,
  rates?: Record<string, number>,
): string | null {
  if (tour.price_from == null || !tour.currency) return null;
  const source = tour.currency.toUpperCase();
  const target = displayCurrency?.toUpperCase() || source;
  const sourceRate = source === 'USD' ? 1 : rates?.[source];
  const targetRate = target === 'USD' ? 1 : rates?.[target];
  const converted =
    target !== source &&
    Number.isFinite(sourceRate) &&
    Number.isFinite(targetRate) &&
    Number(sourceRate) > 0 &&
    Number(targetRate) > 0;
  const amount = converted
    ? (tour.price_from * Number(sourceRate)) / Number(targetRate)
    : tour.price_from;
  const price = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: converted ? target : source,
    currencyDisplay: 'code',
    maximumFractionDigits: 0,
  }).format(amount);
  return converted ? `≈ ${price}` : price;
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

const DESTINATION_COUNTRIES: Record<string, string> = {
  Portugal: 'PT',
  Switzerland: 'CH',
  Namibia: 'NA',
  Netherlands: 'NL',
  Estonia: 'EE',
  'South Africa': 'ZA',
  Italy: 'IT',
  Lithuania: 'LT',
  Iceland: 'IS',
  'Sri Lanka': 'LK',
  Tunisia: 'TN',
  Maldives: 'MV',
  Austria: 'AT',
  'Czech Republic': 'CZ',
  Luxembourg: 'LU',
  Albania: 'AL',
  'French Polynesia': 'PF',
  Egypt: 'EG',
  'Costa Rica': 'CR',
  Greece: 'GR',
  Thailand: 'TH',
  Kenya: 'KE',
  Finland: 'FI',
  India: 'IN',
  Zimbabwe: 'ZW',
  Ecuador: 'EC',
  Zambia: 'ZM',
  'North Macedonia': 'MK',
  Tanzania: 'TZ',
  Chile: 'CL',
  Turkey: 'TR',
  Slovakia: 'SK',
  Mongolia: 'MN',
  Mexico: 'MX',
  Poland: 'PL',
  Indonesia: 'ID',
  Hungary: 'HU',
  'New Zealand': 'NZ',
  Montenegro: 'ME',
  Laos: 'LA',
  Belgium: 'BE',
  Serbia: 'RS',
  Canada: 'CA',
  Spain: 'ES',
  Bhutan: 'BT',
  Denmark: 'DK',
  Liechtenstein: 'LI',
  Taiwan: 'TW',
  Philippines: 'PH',
  Australia: 'AU',
  Bulgaria: 'BG',
  Argentina: 'AR',
  Croatia: 'HR',
  Jordan: 'JO',
  Vietnam: 'VN',
  Slovenia: 'SI',
  Kosovo: 'XK',
  Germany: 'DE',
  Colombia: 'CO',
  Ireland: 'IE',
  Moldova: 'MD',
  Brazil: 'BR',
  Botswana: 'BW',
  China: 'CN',
  France: 'FR',
  'United Kingdom': 'GB',
  Georgia: 'GE',
  Rwanda: 'RW',
  Cambodia: 'KH',
  Sweden: 'SE',
  Romania: 'RO',
  Japan: 'JP',
  Latvia: 'LV',
  Israel: 'IL',
  'South Korea': 'KR',
  Norway: 'NO',
  Malta: 'MT',
  Nepal: 'NP',
  Singapore: 'SG',
  Morocco: 'MA',
  Peru: 'PE',
  'United States': 'US',
  Antarctica: 'AQ',
  Malawi: 'MW',
};

const DESTINATION_REGIONS: Record<string, string> = {
  Africa: 'africa',
  Alaska: 'alaska',
  'Caribbean (calendar label)': 'caribbeanCalendar',
  'Cruise shore excursions': 'shoreExcursions',
  Indochina: 'indochina',
  'Leeward and Windward Islands': 'leewardWindward',
  Mediterranean: 'mediterranean',
  'Rhine River': 'rhine',
  Scotland: 'scotland',
  Dalmatia: 'dalmatia',
  'Ionian Sea': 'ionianSea',
  Aeolian: 'aeolianIslands',
};

export function tourDestinationLabel(
  destination: string,
  locale: string,
  translate?: (key: string) => string,
): string {
  const region = DESTINATION_REGIONS[destination];
  if (region && translate) return translate(`events.tour.destinationNames.${region}`);
  const code = DESTINATION_COUNTRIES[destination];
  return code
    ? new Intl.DisplayNames([locale], { type: 'region' }).of(code) || destination
    : destination;
}
