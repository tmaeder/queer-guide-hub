// Listing claims: find a claimant's verification code on the listing's website.
//
// Two places count: <meta name="queerguide-verification" content="CODE"> on the
// listing's website page, or the code on any line of
// https://<host>/.well-known/queerguide-verification.txt.
//
// The fetch is a request we make on a stranger's behalf, so it is boxed in:
// https only, no IP literals or local/internal names, no credentials or custom
// ports, manual redirects (at most 3, same host or its www variant), one 8 s
// budget for the whole check and at most 256 KB read per response.
// ponytail: hostnames are not DNS-resolved, so a public name pointing at a private
// address is not caught here; resolve and pin the address if that ever matters.

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>
export type CheckResult = 'meta' | 'file' | 'not_found' | 'fetch_failed' | 'unsafe_url'

const MAX_REDIRECTS = 3
const MAX_BYTES = 256 * 1024
const FILE_PATH = '/.well-known/queerguide-verification.txt'

/** The website as an https URL we are willing to fetch, or null. */
export function safeHttpsUrl(raw: string): URL | null {
  let text = (raw ?? '').trim()
  if (!text) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.replace(/\.$/, '')
  if (
    !host.includes('.') ||
    host.startsWith('[') ||
    /^\d+(\.\d+){3}$/.test(host) ||
    host === 'localhost' ||
    /\.(localhost|local|internal)$/.test(host)
  ) {
    return null
  }
  return url
}

/** Same host, or one is the www variant of the other. */
export function sameSiteHost(a: string, b: string): boolean {
  const bare = (h: string) => h.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
  return bare(a) === bare(b)
}

export function wellKnownUrl(url: URL): string {
  return `https://${url.hostname}${FILE_PATH}`
}

function attribute(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'))
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null
}

export function metaHasCode(html: string, code: string): boolean {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (attribute(tag, 'name')?.trim().toLowerCase() !== 'queerguide-verification') continue
    if (attribute(tag, 'content')?.trim() === code) return true
  }
  return false
}

export function fileHasCode(text: string, code: string): boolean {
  return text.split(/\r?\n/).some((line) => line.trim() === code)
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
  }
  await reader.cancel().catch(() => {})
  const all = new Uint8Array(Math.min(size, MAX_BYTES))
  let offset = 0
  for (const chunk of chunks) {
    const part = chunk.subarray(0, all.length - offset)
    all.set(part, offset)
    offset += part.length
    if (offset >= all.length) break
  }
  return new TextDecoder().decode(all)
}

/** Body of the final response (empty unless 2xx). Throws on network errors and refused redirects. */
async function fetchPage(start: URL, fetchFn: FetchFn, signal: AbortSignal): Promise<string> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchFn(url.href, {
      redirect: 'manual',
      signal,
      headers: { 'User-Agent': 'QueerGuide-ListingVerify/1.0', Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' },
    })
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => {})
      const next = safeHttpsUrl(new URL(location, url).href)
      if (!next || !sameSiteHost(start.hostname, next.hostname)) throw new Error('redirect refused')
      url = next
      continue
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return ''
    }
    return await readCapped(res)
  }
  throw new Error('too many redirects')
}

/** Looks for the code on the listing's website page, then in the well-known file. */
export async function checkWebsite(
  website: string,
  code: string,
  fetchFn: FetchFn = fetch,
  timeoutMs = 8000,
): Promise<CheckResult> {
  const url = safeHttpsUrl(website)
  if (!url) return 'unsafe_url'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let answered = false
  try {
    try {
      const html = await fetchPage(url, fetchFn, controller.signal)
      answered = true
      if (metaHasCode(html, code)) return 'meta'
    } catch {
      // try the file
    }
    try {
      const text = await fetchPage(new URL(wellKnownUrl(url)), fetchFn, controller.signal)
      answered = true
      if (fileHasCode(text, code)) return 'file'
    } catch {
      // nothing more to try
    }
    return answered ? 'not_found' : 'fetch_failed'
  } finally {
    clearTimeout(timer)
  }
}
