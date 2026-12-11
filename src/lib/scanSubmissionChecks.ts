// Pre-submit checks for scanned items, so a submission that the pipeline will
// reject is visible BEFORE the user sends it.
//
// On 2026-12-10, 26 events scanned from a club's agenda link were submitted
// with only a venue name and every one was rejected for having no location —
// the user found out afterwards, from a list of red "Rejected" badges.
//
// The location rule mirrors what actually reaches pipeline-validate: a venue
// pick, a city, an address (geocoded upstream before validation) or coordinates.

import type { BuiltSubmission, FlyerScanItem } from '@/hooks/useFlyerScan';

function filled(v: unknown): boolean {
  return typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined;
}

/** True when an event row carries no location the pipeline accepts. */
export function eventLacksLocation(row: BuiltSubmission): boolean {
  if (row.content_type !== 'event') return false;
  const d = row.data;
  if (filled(d.venue_id) || filled(d.city) || filled(d.address)) return false;
  const lat = Number(d.latitude);
  const lng = Number(d.longitude);
  return !(Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0);
}

/**
 * True when an event row starts before today. A scanned agenda lists upcoming
 * dates, so a past one is almost always a wrong year read off a date printed
 * without one (Christmas 2026 was submitted as 2024-12-25).
 */
export function eventStartsInPast(row: BuiltSubmission, now: Date = new Date()): boolean {
  if (row.content_type !== 'event') return false;
  const raw = row.data.start_date;
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const start = new Date(raw);
  if (Number.isNaN(start.getTime())) return false;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return start.getTime() < startOfToday.getTime();
}

/** A matched venue strong enough to pre-select without asking. */
export const PRESELECT_SCORE = 0.95;

/**
 * The venue candidate to pre-select for a scanned event, or undefined.
 * A name match alone is not enough — the guide holds same-name venues in
 * different cities — so the candidate must also sit in the city the scan
 * matched, and no other candidate may score as high.
 */
export function corroboratedVenueId(item: FlyerScanItem): string | undefined {
  if (item.detected_type !== 'event') return undefined;
  const cityId = item.matches.city?.id;
  if (!cityId) return undefined;
  const strong = item.matches.venue_candidates.filter((v) => v.score >= PRESELECT_SCORE);
  if (strong.length !== 1) return undefined;
  return strong[0].city_id === cityId ? strong[0].id : undefined;
}
