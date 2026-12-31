/** Local-only, opt-in invocation deadline primitive. Never races away live I/O. */
export class InvocationDeferred extends Error {
  constructor() {
    super('invocation deadline exhausted')
    this.name = 'InvocationDeferred'
  }
}

export function requireBudget(deadlineAt: number, reserveMs = 0): number {
  const remaining = deadlineAt - Date.now() - reserveMs
  if (!Number.isFinite(remaining) || remaining <= 0) throw new InvocationDeferred()
  return remaining
}

/** Keep both clocks active through the entire response-body consumption. The
 * callback must pass signal to all its network operations and await them. A
 * deadline abort is distinguished from an ordinary per-request timeout, so a
 * caller's exhausted budget cannot be classified as a provider failure. */
export async function withInvocationDeadline<T>(
  deadlineAt: number,
  perRequestMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const remaining = requireBudget(deadlineAt)
  if (!Number.isFinite(perRequestMs) || perRequestMs <= 0) throw new RangeError('invalid request timeout')
  const controller = new AbortController()
  const budgetLimited = remaining <= perRequestMs
  const timer = setTimeout(() => controller.abort(), Math.min(remaining, perRequestMs))
  try {
    const value = await operation(controller.signal)
    if (budgetLimited && controller.signal.aborted) throw new InvocationDeferred()
    requireBudget(deadlineAt)
    if (controller.signal.aborted) throw new DOMException('request timeout', 'AbortError')
    return value
  } catch (error) {
    if ((budgetLimited && controller.signal.aborted) || Date.now() >= deadlineAt) throw new InvocationDeferred()
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** Do not begin a wait that cannot complete within the caller's allowance. */
export async function waitWithinDeadline(deadlineAt: number, requestedMs: number): Promise<void> {
  if (!Number.isFinite(requestedMs) || requestedMs < 0) throw new RangeError('invalid wait')
  if (requestedMs >= requireBudget(deadlineAt)) throw new InvocationDeferred()
  await new Promise<void>(resolve => setTimeout(resolve, requestedMs))
  requireBudget(deadlineAt)
}
