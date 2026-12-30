type ArtworkReuseIdentity = { url: string; content_hash: string }

// Only the reuse count is incidental. Unknown evidence fields must be reviewed.
export function artworkReuseAcceptanceIdentity(
  code: string,
  evidence: unknown,
): ArtworkReuseIdentity | null {
  if (code !== 'IMAGE_CONTENT_REUSED' || !evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return null
  const value = evidence as Record<string, unknown>
  const keys = Object.keys(value)
  if (keys.length !== 3 || keys.some((key) => !['url', 'content_hash', 'event_count'].includes(key))) return null
  if (typeof value.url !== 'string' || value.url.trim() !== value.url || !/^https?:\/\//.test(value.url)) return null
  try {
    if (!new URL(value.url).hostname) return null
  } catch {
    return null
  }
  if (typeof value.content_hash !== 'string' || !/^[a-f0-9]{64}$/.test(value.content_hash)) return null
  if (typeof value.event_count !== 'number' || !Number.isSafeInteger(value.event_count) || value.event_count < 10) return null
  return { url: value.url, content_hash: value.content_hash }
}

export function matchesAcceptedArtworkReuse(code: string, current: unknown, accepted: unknown): boolean {
  const next = artworkReuseAcceptanceIdentity(code, current)
  const prior = artworkReuseAcceptanceIdentity(code, accepted)
  return !!next && !!prior && next.url === prior.url && next.content_hash === prior.content_hash
}
