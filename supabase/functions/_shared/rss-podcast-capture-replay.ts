type Capture = { source_entity_id: string; raw_data: Record<string, unknown>; normalized_data?: unknown; source_type?: string }
type Reply = { data: unknown; error: { message?: string } | null }

function captureSize(row: Capture): number {
  try { return new TextEncoder().encode(JSON.stringify(row)).length } catch { return Infinity }
}

/** Only RSS podcast captures use the full-payload guard. Never send one to
 * the legacy text-only rejection RPC, even when the new check fails open. */
export function isRssPodcastCapture(sourceName: string, row: Capture): boolean {
  return sourceName === 'rss-news' && row.raw_data.media_type === 'podcast'
}

export async function settledRssPodcastCaptures(
  rows: Capture[],
  lookup: (items: { id: string; raw: Record<string, unknown>; normalized: unknown }[]) => PromiseLike<Reply>,
): Promise<Set<string>> {
  const settled = new Set<string>()
  // Bounded request count/bytes and linear identity qualification. No source
  // payload is logged. Duplicate input identity is not safe to settle.
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.source_entity_id, (counts.get(row.source_entity_id) ?? 0) + 1)
  const chunks: Capture[][] = []
  let chunk: Capture[] = [], bytes = 0
  for (const row of rows) {
    if ((row.source_type !== undefined && row.source_type !== 'rss-news') ||
        row.raw_data.media_type !== 'podcast' || row.source_entity_id !== row.raw_data.url ||
        counts.get(row.source_entity_id) !== 1 || typeof row.raw_data.source_id !== 'string' ||
        !row.normalized_data) continue
    const size = captureSize(row)
    if (size > 262144) continue
    if (chunk.length === 20 || (chunk.length && bytes + size > 1048576)) {
      chunks.push(chunk); chunk = []; bytes = 0
    }
    chunk.push(row); bytes += size
  }
  if (chunk.length) chunks.push(chunk)
  for (const chunk of chunks) {
    try {
      const { data, error } = await lookup(chunk.map(row => ({
        id: row.source_entity_id, raw: row.raw_data, normalized: row.normalized_data,
      })))
      if (error || !Array.isArray(data)) continue
      // Validate every response identity against the same request. A malformed
      // or ambiguous response fails the chunk open, never filters other rows.
      const matched = new Set<string>()
      let valid = true
      for (const value of data) {
        if (!value || typeof value !== 'object') { valid = false; break }
        const result = value as { source_entity_id?: unknown; source_id?: unknown }
        const candidates = chunk.filter(row => row.source_entity_id === result.source_entity_id &&
          row.raw_data.source_id === result.source_id)
        if (candidates.length !== 1 || matched.has(candidates[0].source_entity_id)) { valid = false; break }
        matched.add(candidates[0].source_entity_id)
      }
      if (valid) for (const id of matched) settled.add(id)
    } catch { /* No proof: send the capture through normal ingestion. */ }
  }
  return settled
}
