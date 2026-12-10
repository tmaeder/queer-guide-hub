import { describe, expect, it } from 'vitest';
import {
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
