import { callRpc, type RpcResult } from '../_shared/pg-rpc.ts'
import { InvocationDeferred, requireBudget } from './strict-invocation-deadline.ts'

/** Preserve the default RPC timeout, but never dispatch with an exhausted
 * strict caller budget. On an uncertain shortened timeout, never retry a slot
 * debit or breaker write, or choose another provider from that uncertainty. */
export async function callRpcWithinDeadline<T>(fn: string, args: Record<string, unknown>, strictDeadlineAt?: number): Promise<RpcResult<T>> {
  if (strictDeadlineAt === undefined) return callRpc<T>(fn, args)
  const remaining = requireBudget(strictDeadlineAt)
  const shortened = remaining <= 5_000
  const result = await callRpc<T>(fn, args, Math.min(remaining, 5_000))
  if (shortened && !result.ok && result.error === 'timeout') throw new InvocationDeferred()
  requireBudget(strictDeadlineAt)
  return result
}
