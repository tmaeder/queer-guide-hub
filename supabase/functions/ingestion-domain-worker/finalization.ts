export interface RpcFailure { code?: string; message: string; details?: string }
export interface RpcOutcome<T> { data: T | null; error: RpcFailure | null }
export class QueueFinalizationError extends Error {
  constructor(readonly failure: RpcFailure, readonly attempts: number) {
    super(`finish: ${failure.message}`)
    this.name = 'QueueFinalizationError'
  }
}
const TRANSIENT_CODES = new Set(['PGRST000', 'PGRST001', 'PGRST002', 'PGRST003', '53300', '57P01', '57P02', '57P03'])
function transient(failure: RpcFailure): boolean {
  if (failure.code) return TRANSIENT_CODES.has(failure.code) || failure.code.startsWith('08')
  return /fetch failed|failed to fetch|network|connection (?:reset|closed)|abort|timeout|timed out|bad gateway|service unavailable|gateway timeout|schema cache.*retrying/i.test(failure.message)
}
export interface RetryOptions {
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  random?: () => number
}
/** Only retry the receipt-backed acknowledgment, never the processing stages. */
export async function finalizeQueueWithRetry<T>(
  invoke: (signal: AbortSignal) => Promise<RpcOutcome<T>>,
  options: RetryOptions = {},
): Promise<{ data: T; attempts: number; recovered: boolean }> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const random = options.random ?? Math.random
  const deadline = now() + 25_000
  let last: RpcFailure = { message: 'acknowledgment deadline exceeded' }
  for (let attempt = 1; attempt <= 5; attempt++) {
    const remaining = deadline - now()
    if (remaining <= 0) throw new QueueFinalizationError(last, attempt - 1)
    try {
      const response = await invoke(AbortSignal.timeout(Math.max(1, Math.min(4_000, remaining))))
      if (!response.error && response.data !== null) return { data: response.data, attempts: attempt, recovered: attempt > 1 }
      last = response.error ?? { code: 'missing_ack', message: 'missing queue acknowledgment' }
    } catch (error) {
      // Fetch exceptions are ambiguous: the receipt makes replay safe even if
      // the database committed and only the HTTP response was lost.
      last = { message: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }
    }
    if (!transient(last) || attempt === 5) throw new QueueFinalizationError(last, attempt)
    const delay = Math.min(500 * 2 ** (attempt - 1) * (0.75 + random() * 0.5), Math.max(0, deadline - now()))
    if (delay > 0) await sleep(delay)
  }
  throw new QueueFinalizationError(last, 5)
}
