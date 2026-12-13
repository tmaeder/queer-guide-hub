// Listing claims: find a claimant's verification code on the listing's website.
//
// Two places count: <meta name="queerguide-verification" content="CODE"> in the
// <head> of the listing's website page itself (not after a redirect to another path),
// or the code on any line of https://<host>/.well-known/queerguide-verification.txt
// served as text/plain at exactly that path. Codes compare case-insensitively.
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
  // Parsers disagree on backslashes ("site.example\\@evil.example"); refuse them.
  if (!text || text.includes('\\')) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:' || url.port || url.username !== '' || url.password !== '') return null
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

/** Attributes of one tag in document order; the first occurrence of a name wins, as in browsers. */
function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>()
  const inner = tag.replace(/^<meta/i, '')
  for (const m of inner.matchAll(/\s([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) {
    const name = m[1].toLowerCase()
    if (found.has(name)) continue
    found.set(name, (m[2] ?? '').replace(/^(["'])([\s\S]*)\1$/, '$2'))
  }
  return found
}

/** The document head with comments and non-rendered blocks removed. */
function headOnly(html: string): string {
  const clean = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|template|noscript|title|textarea)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
  const end = clean.search(/<\/head\b/i)
  if (end >= 0) return clean.slice(0, end)
  const body = clean.search(/<body\b/i)
  return body >= 0 ? clean.slice(0, body) : clean
}

export function metaHasCode(html: string, code: string): boolean {
  const want = code.toLowerCase()
  for (const tag of headOnly(html).match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag)
    if (attrs.get('name')?.trim().toLowerCase() !== 'queerguide-verification') continue
    if (attrs.get('content')?.trim().toLowerCase() === want) return true
  }
  return false
}

export function fileHasCode(text: string, code: string): boolean {
  const want = code.toLowerCase()
  return text.split(/\r?\n/).some((line) => line.trim().toLowerCase() === want)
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

interface Page {
  url: URL
  contentType: string
  body: string
}

/** The final response (body empty unless 2xx). Throws on network errors and refused redirects. */
async function fetchPage(start: URL, fetchFn: FetchFn, signal: AbortSignal): Promise<Page> {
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
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return { url, contentType, body: '' }
    }
    return { url, contentType, body: await readCapped(res) }
  }
  throw new Error('too many redirects')
}

function samePath(a: URL, b: URL): boolean {
  const norm = (u: URL) => u.pathname.replace(/\/+$/, '') || '/'
  return norm(a) === norm(b)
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
      const page = await fetchPage(url, fetchFn, controller.signal)
      answered = true
      // Only the listing's own page counts, not wherever it redirects to.
      if (samePath(page.url, url) && metaHasCode(page.body, code)) return 'meta'
    } catch {
      // try the file
    }
    try {
      const file = await fetchPage(new URL(wellKnownUrl(url)), fetchFn, controller.signal)
      answered = true
      if (
        file.url.pathname === FILE_PATH &&
        file.contentType.startsWith('text/plain') &&
        !/<html|<body|<!doctype/i.test(file.body) &&
        fileHasCode(file.body, code)
      ) {
        return 'file'
      }
    } catch {
      // nothing more to try
    }
    return answered ? 'not_found' : 'fetch_failed'
  } finally {
    clearTimeout(timer)
  }
}
