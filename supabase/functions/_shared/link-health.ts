// Shared link-health probing for venue-url-checker + marketplace-link-checker.
//
// Conservative by design: a link is only "dead" on an explicit 404/410. Bot
// protection, rate limiting and HEAD-unsupported servers (401/403/405/429) mean
// the site is ALIVE — classifying those as broken caused false venue demotions
// and false marketplace deactivations (the reason cron 198 was paused). Network
// errors are treated as transient ('timeout'), never as dead.
//
// SSRF: URLs come from the database (venue websites, listing URLs, article
// URLs), so probeLink refuses private/loopback/metadata targets up front and
// returns 'unsafe' — never fetched, never classified as dead.

import { assertPublicHttpUrl } from './ssrf-guard.ts'

export type LinkStatus = 'ok' | 'redirect' | 'broken' | 'blocked' | 'timeout' | 'unknown' | 'unsafe'

/** Classify a single HTTP status code. Only 404/410 are confirmed-dead. */
export function classifyHttpStatus(code: number): LinkStatus {
  if (code >= 200 && code < 300) return 'ok'
  if (code >= 300 && code < 400) return 'redirect'
  if (code === 404 || code === 410) return 'broken'
  // Alive, just blocking us: bot wall / auth / rate limit / HEAD unsupported.
  if (code === 401 || code === 403 || code === 405 || code === 429) return 'blocked'
  // Other 4xx and all 5xx are ambiguous/transient — never auto-dead.
  return 'unknown'
}

/** True ONLY for a confirmed-dead link — the only case safe to demote/deactivate on. */
export function isDeadLink(status: LinkStatus): boolean {
  return status === 'broken'
}

const DEFAULT_UA = 'QueerGuide-LinkChecker/1.0 (+https://queer.guide/about)'

export interface LinkProbe {
  status: LinkStatus
  /** URL the probe ended on. Differs from the input when redirects were followed. */
  finalUrl: string
  hops: number
}

const MAX_HOPS = 5

/**
 * Use HEAD where supported. Retry with GET only for method-not-allowed.
 * Access blocks and rate limits end the probe immediately.
 *
 * Redirects are FOLLOWED (up to MAX_HOPS, each hop SSRF-checked) and the
 * terminal response is what gets classified. Until 2026-12 a 3xx was returned
 * as 'redirect' and never followed, so 40% of venue websites (http→https,
 * www, moved domains) reported no liveness at all — and existence-probe
 * counted 'redirect' as ALIVE evidence even when the chain ended in a 404.
 * A chain that exceeds MAX_HOPS or has no Location is 'unknown', never alive.
 */
export async function probeLinkDetailed(
  url: string,
  opts: { timeoutMs?: number; ua?: string; fetchImpl?: typeof fetch } = {},
): Promise<LinkProbe> {
  try {
    assertPublicHttpUrl(url)
  } catch {
    return { status: 'unsafe', finalUrl: url, hops: 0 }
  }

  const doFetch = opts.fetchImpl ?? fetch
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 8_000)
  const attempt = async (target: string, method: 'HEAD' | 'GET'): Promise<Response> => {
    const response = await doFetch(target, {
      method,
      redirect: 'manual',
      signal,
      headers: { 'User-Agent': opts.ua ?? DEFAULT_UA },
    })
    await response.body?.cancel()
    return response
  }

  let current = url
  try {
    for (let hops = 0; hops <= MAX_HOPS; hops++) {
      let res = await attempt(current, 'HEAD')
      if (res.status === 405) res = await attempt(current, 'GET')
      const status = classifyHttpStatus(res.status)
      if (status !== 'redirect') return { status, finalUrl: current, hops }

      const location = res.headers.get('location')
      if (!location) return { status: 'unknown', finalUrl: current, hops }
      let next: string
      try {
        next = new URL(location, current).toString()
        assertPublicHttpUrl(next)
      } catch {
        // Redirect into a private range or to garbage: never follow, never "dead".
        return { status: 'unsafe', finalUrl: current, hops }
      }
      current = next
    }
    return { status: 'unknown', finalUrl: current, hops: MAX_HOPS }
  } catch {
    return { status: 'timeout', finalUrl: current, hops: 0 }
  }
}

export async function probeLink(
  url: string,
  opts: { timeoutMs?: number; ua?: string; fetchImpl?: typeof fetch } = {},
): Promise<LinkStatus> {
  return (await probeLinkDetailed(url, opts)).status
}
