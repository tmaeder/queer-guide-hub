type BatchResult<T> = { data: T[] | null; error: { message: string } | null; circuitOpen: boolean }

// The weekly import requests 250 countries. Each RPC has its own statement deadline.
export async function commitCountries<T>(
  requested: number,
  commit: (limit: number) => Promise<BatchResult<T>>,
): Promise<BatchResult<T>> {
  const total = Number(requested)
  if (!Number.isSafeInteger(total) || total < 1 || total > 500) {
    return { data: null, error: { message: 'Invalid country batch size' }, circuitOpen: false }
  }
  const rows: T[] = []
  while (rows.length < total) {
    const limit = Math.min(25, total - rows.length)
    const result = await commit(limit)
    // A prior RPC transaction may already have committed. Retain only its acknowledged rows.
    if (result.error || result.circuitOpen) return { ...result, data: rows.length ? rows : null }
    const batch = result.data ?? []
    rows.push(...batch)
    if (batch.length < limit) break
  }
  return { data: rows, error: null, circuitOpen: false }
}
