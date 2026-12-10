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
