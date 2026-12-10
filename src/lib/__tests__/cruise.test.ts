import { describe, expect, it } from 'vitest';
import {
  EMPTY_CRUISE_FILTERS,
  cruiseFiltersToParams,
  cruiseListArgs,
  parseCruiseFilters,
  routeCoordinates,
  upcomingMonths,
  formatPortTime,
  isStatusStale,
  portCountryWarnings,
  portRiskKind,
  routeSummary,
  type CruisePort,
} from '@/lib/cruise';

const port = (over: Partial<CruisePort> & { seq: number }): CruisePort => ({
  day_number: over.seq,
  port_date: null,
  is_sea_day: false,
  arrive_time: null,
  depart_time: null,
  is_overnight: false,
  status: 'scheduled',
  note: null,
  city: null,
  country: null,
  risk: null,
  ...over,
});
const country = (id: string, name: string) => ({ id, name, code: id, slug: name.toLowerCase() });
const city = (name: string) => ({
  id: name,
  name,
  slug: name.toLowerCase(),
  latitude: null,
  longitude: null,
});
const safe = { high_risk: false, criminalized: false, death_penalty: 'none' as const };
const crim = { high_risk: true, criminalized: true, death_penalty: 'none' as const };

describe('portRiskKind', () => {
  it('keeps confirmed and possible death penalty apart', () => {
    expect(portRiskKind({ ...crim, death_penalty: 'confirmed' })).toBe('death_confirmed');
    expect(portRiskKind({ ...crim, death_penalty: 'possible' })).toBe('death_possible');
    expect(portRiskKind(crim)).toBe('criminalized');
    expect(portRiskKind(safe)).toBeNull();
    expect(portRiskKind(null)).toBeNull();
  });
});

describe('portCountryWarnings', () => {
  const ports: CruisePort[] = [
    port({ seq: 1, city: city('Miami'), country: country('US', 'United States'), risk: safe }),
    port({ seq: 2, is_sea_day: true }),
    port({ seq: 3, city: city('Ocho Rios'), country: country('JM', 'Jamaica'), risk: crim }),
    port({ seq: 4, city: city('Montego Bay'), country: country('JM', 'Jamaica'), risk: crim }),
    port({
      seq: 5,
      city: city('Alexandria'),
      country: country('EG', 'Egypt'),
      risk: crim,
      status: 'cancelled',
    }),
    port({
      seq: 6,
      city: city('Abu Dhabi'),
      country: country('AE', 'United Arab Emirates'),
      risk: { ...crim, death_penalty: 'possible' },
    }),
  ];

  it('groups by country, worst first, and skips cancelled calls and sea days', () => {
    const w = portCountryWarnings(ports);
    expect(w.map((x) => [x.country.code, x.kind, x.ports])).toEqual([
      ['AE', 'death_possible', ['Abu Dhabi']],
      ['JM', 'criminalized', ['Ocho Rios', 'Montego Bay']],
    ]);
  });

  it('returns nothing for a route with no risky port', () => {
    expect(portCountryWarnings([ports[0], ports[1]])).toEqual([]);
  });
});

describe('routeSummary', () => {
  it('lists called ports in order without sea days or cancelled calls', () => {
    expect(
      routeSummary([
        port({ seq: 1, city: city('Miami') }),
        port({ seq: 2, is_sea_day: true }),
        port({ seq: 3, city: city('Alexandria'), status: 'cancelled' }),
        port({ seq: 4, city: city('Cozumel'), status: 'substituted' }),
      ]),
    ).toEqual(['Miami', 'Cozumel']);
  });
});

describe('formatPortTime / isStatusStale', () => {
  it('trims Postgres time to HH:MM', () => {
    expect(formatPortTime('08:00:00')).toBe('08:00');
    expect(formatPortTime(null)).toBeNull();
  });

  it('treats a missing or old check as stale', () => {
    const now = new Date('2027-01-31T00:00:00Z');
    expect(isStatusStale(null, now)).toBe(true);
    expect(isStatusStale('2026-12-01T00:00:00Z', now)).toBe(true);
    expect(isStatusStale('2027-01-20T00:00:00Z', now)).toBe(false);
  });
});

describe('cruise list filters', () => {
  it('round-trips through the URL and drops off-vocabulary values', () => {
    const f = parseCruiseFilters(
      new URLSearchParams(
        'month=2027-02&region=caribbean&crowd=women&length=week&available=1&type=bogus',
      ),
    );
    expect(f).toEqual({
      month: '2027-02',
      region: 'caribbean',
      type: null,
      crowd: 'women',
      length: 'week',
      hideSoldOut: true,
    });
    expect(parseCruiseFilters(cruiseFiltersToParams(f))).toEqual(f);
    expect(parseCruiseFilters(new URLSearchParams('month=2027-13')).month).toBeNull();
  });

  it('turns a month into a date window that never starts in the past', () => {
    const args = cruiseListArgs({ ...EMPTY_CRUISE_FILTERS, month: '2027-02' }, '2027-02-10');
    expect(args.p_from).toBe('2027-02-10');
    expect(args.p_to).toBe('2027-02-28');
    const later = cruiseListArgs({ ...EMPTY_CRUISE_FILTERS, month: '2027-06' }, '2027-02-10');
    expect([later.p_from, later.p_to]).toEqual(['2027-06-01', '2027-06-30']);
  });

  it('maps length buckets to night ranges', () => {
    const at = (length: 'short' | 'week' | 'long') =>
      cruiseListArgs({ ...EMPTY_CRUISE_FILTERS, length }, '2027-01-01');
    expect([at('short').p_min_nights, at('short').p_max_nights]).toEqual([null, 5]);
    expect([at('week').p_min_nights, at('week').p_max_nights]).toEqual([6, 10]);
    expect([at('long').p_min_nights, at('long').p_max_nights]).toEqual([11, null]);
  });

  it('lists upcoming months from the current one', () => {
    expect(upcomingMonths(new Date('2026-11-15T00:00:00Z'), 3)).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
  });
});

describe('routeCoordinates', () => {
  it('keeps called ports with coordinates, in order', () => {
    const c = (name: string, lat: number | null, lng: number | null) => ({
      id: name,
      name,
      slug: name,
      latitude: lat,
      longitude: lng,
    });
    expect(
      routeCoordinates([
        port({ seq: 1, city: c('A', 26, -80) }),
        port({ seq: 2, is_sea_day: true }),
        port({ seq: 3, city: c('B', 18, -77), status: 'cancelled' }),
        port({ seq: 4, city: c('C', null, null) }),
        port({ seq: 5, city: c('D', 20, -86) }),
      ]),
    ).toEqual([
      [-80, 26],
      [-86, 20],
    ]);
  });
});
