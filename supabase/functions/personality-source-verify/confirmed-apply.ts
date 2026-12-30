// Do not count a disposition unless the guarded RPC explicitly confirmed it.
// A transport error may hide a committed write: never repeat it in this request.
export function confirmedApply(expectedState: string, response: {data?: unknown; error?: unknown}): 'applied' | 'refused' | 'unknown' {
  if (response.error) return 'unknown'
  const data = response.data
  if (!data || typeof data !== 'object') return 'unknown'
  const result = data as {ok?: unknown; state?: unknown}
  if (result.ok === false) return 'refused'
  return result.ok === true && result.state === expectedState ? 'applied' : 'unknown'
}

/** Invoke the existing guarded writer once, never retry a missing acknowledgement. */
export async function applyOnce(
  expectedState: string,
  apply: () => PromiseLike<{data?: unknown; error?: unknown}>,
): Promise<ReturnType<typeof confirmedApply>> {
  try {
    return confirmedApply(expectedState, await apply())
  } catch {
    return 'unknown'
  }
}
