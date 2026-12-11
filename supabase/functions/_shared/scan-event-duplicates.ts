// scan-event-duplicates — a scanned event's "possible duplicate" must be on the
// same date.
//
// analyze-flyer offers same-title events as possible duplicates, and the scan
// results screen lets the submitter "Link & enrich" one. The title match ignored
// the date, so a club night that recurs every week offered its past editions:
// in June 2026 two Lab.Oratory nights ("FRIDAY FUCK 2-4-1", "YELLOW FACTS")
// were linked to the 2025 events of the same name, and on approval their
// details were written into those year-old listings instead of creating the
// June events. A recurring night is many events, not one.
//
// Pure (no Deno/network) so it is unit-testable; the caller fetches the dates.

/** Candidates more than this far from the scanned start are a different night. */
export const DUPLICATE_WINDOW_MS = 36 * 60 * 60 * 1000

export interface DatedCandidate {
  id: string
  start_date: string | null
}

/**
 * Keeps candidates whose start is within DUPLICATE_WINDOW_MS of `scannedStart`.
 * The window is wider than a day because scanned times carry no offset. With
 * no usable scanned date nothing can be judged and the list is kept as it is;
 * a candidate with no date is dropped when the scan has one.
 */
export function sameNightDuplicates<T extends DatedCandidate>(candidates: T[], scannedStart: unknown): T[] {
  const t = typeof scannedStart === 'string' && scannedStart.trim() ? Date.parse(scannedStart) : NaN
  if (!Number.isFinite(t)) return candidates
  return candidates.filter((c) => {
    const ct = c.start_date ? Date.parse(c.start_date) : NaN
    return Number.isFinite(ct) && Math.abs(ct - t) <= DUPLICATE_WINDOW_MS
  })
}
