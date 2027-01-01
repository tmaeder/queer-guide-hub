// The job-runner contract distinguishes a successful complete invocation
// from an acknowledged but incomplete one. Keep this assembly testable
// alongside the actual, unchanged runner classifier.
export function verifierResponse(
  dryRun: boolean,
  changed: number,
  tally: Record<string, number>,
  results: unknown[],
  deferred: number,
) {
  return {
    success: deferred === 0,
    dry_run: dryRun,
    processed: results.length,
    examined: results.length,
    changed,
    tally,
    results,
    ...(deferred > 0 ? { partial: true, reason: 'verifier_deadline_deferred', deferred } : {}),
  }
}
