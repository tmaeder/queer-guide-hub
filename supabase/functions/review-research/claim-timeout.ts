// A claim that hits PostgREST's 8 s statement timeout is load on the instance,
// not a fault in this worker. Three such runs auto-paused review_research on
// 2026-12-21 and it stayed off for two days. A timeout is recorded as a skipped
// run, which leaves consecutive_failures alone. The sixth timeout in a row
// (about 30 minutes at the 5-minute schedule) is a real failure again, so a
// lasting outage still reaches auto-pause.
export const CLAIM_TIMEOUT_SKIPS = 5

export function isStatementTimeout(message: string): boolean {
  return /canceling statement due to statement timeout|\b57014\b/.test(message)
}

/** Prior finished runs, newest first. True when the last CLAIM_TIMEOUT_SKIPS were all skipped timeouts. */
export function escalateClaimTimeout(priorSummaries: Array<Record<string, unknown> | null>): boolean {
  if (priorSummaries.length < CLAIM_TIMEOUT_SKIPS) return false
  return priorSummaries.slice(0, CLAIM_TIMEOUT_SKIPS).every(s => s?.skipped === 'claim_timeout')
}
