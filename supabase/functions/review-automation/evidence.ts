import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'
import type { Evidence } from './policy.ts'
import { readableSource } from './readable-source.ts'
import { isSecurityChallenge, SourceChallengeError } from './security-challenge.ts'
export function sourceUrl(raw: string): URL {
  const url = assertPublicHttpUrl(raw)
  const hasCredentials = Boolean(url.username) || Boolean(url.password)
  const allowedPort = !url.port || url.port === '443'
  const credentialKey = /^(?:access_token|refresh_token|token|auth|authorization|api_?key|key|password|secret|signature|sig|session(?:_?id)?|user_id|account_id|email|code|x-amz-.+|x-goog-.+)$/i
  const credentialQuery = [...url.searchParams.keys()].some(key => credentialKey.test(key))
  const credentialFragment = /(?:^|[?&])(?:access_token|refresh_token|token|auth|password|secret|session(?:_?id)?)=/i.test(url.hash.slice(1))
  if (url.protocol !== 'https:' || hasCredentials || !allowedPort || credentialQuery || credentialFragment) throw new Error('Unsupported source URL')
  return url
}
/** Bound memory, redirects, response time and destinations; source text never becomes instructions. */
export async function fetchEvidence(raw: string, fetcher: typeof fetch = fetch): Promise<Evidence> {
  let url = sourceUrl(raw)
  const signal = AbortSignal.timeout(12000)
  for (let n = 0; n < 4; n++) {
    const response = await fetcher(url, { redirect: 'manual', signal, headers: { Accept: 'text/html,text/plain,application/json', 'User-Agent': 'QueerGuide-ReviewAutomation/1.0 (https://queer.guide)' } })
    if (response.status >= 300 && response.status < 400) {
      const target = response.headers.get('location'); await response.body?.cancel()
      if (!target) throw new Error('Source redirect has no location')
      url = sourceUrl(new URL(target, url).href)
      continue
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Source HTTP ${response.status}`) }
    const type = response.headers.get('content-type') ?? ''
    if (!/text\/|application\/(?:json|ld\+json)/i.test(type)) { await response.body?.cancel(); throw new Error('Source requires visual or non-text research') }
    if (!response.body) throw new Error('Empty source')
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let text = ''; let bytes = 0
    try { while (true) { const part = await reader.read(); if (part.done) break; bytes += part.value.byteLength; if (bytes > 2097152) throw new Error('Source exceeds 2 MiB limit'); text += decoder.decode(part.value, { stream: true }) } text += decoder.decode() }
    finally { await reader.cancel().catch(() => {}) }
    text = readableSource(text, type)
    if (isSecurityChallenge(text)) throw new SourceChallengeError()
    if (text.length < 100) throw new Error('Source has insufficient readable text')
    return { url: url.href, retrieved_at: new Date().toISOString(), text }
  }
  throw new Error('Too many source redirects')
}
