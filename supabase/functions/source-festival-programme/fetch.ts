import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'
import { festivalUrl } from './parse.ts'

const MAX_BYTES = 1500000
const UA = 'QueerGuideBot/1.0 (+https://queer.guide)'

/** Validate DNS as well as literals; every redirect remains on the festival host. */
async function publicHost(url: URL) {
  const records = await Promise.allSettled([
    Deno.resolveDns(url.hostname, 'A'), Deno.resolveDns(url.hostname, 'AAAA'),
  ])
  const addresses = records.flatMap((r) => r.status === 'fulfilled' ? r.value : [])
  if (!addresses.length) throw new Error('Festival hostname did not resolve')
  for (const ip of addresses) assertPublicHttpUrl(`https://${ip.includes(':') ? `[${ip}]` : ip}/`)
}

export async function fetchFestivalPage(raw: string, root: string): Promise<{ body: string; url: string }> {
  let url = festivalUrl(raw, root)
  for (let hop = 0; hop < 4; hop++) {
    await publicHost(url)
    const response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': UA },
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) throw new Error('Festival redirect has no destination')
      url = festivalUrl(new URL(location, url).href, root)
      continue
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Festival website HTTP ${response.status}`)
    }
    const type = response.headers.get('content-type') ?? ''
    if (!/text\/(html|calendar|plain)|application\/(xhtml|ld\+json|json)/i.test(type)) {
      await response.body?.cancel()
      throw new Error('Unsupported programme document type')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Empty programme response')
    const decoder = new TextDecoder()
    let bytes = 0, body = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > MAX_BYTES) throw new Error('Programme page exceeds 1.5 MB')
        body += decoder.decode(value, { stream: true })
      }
      body += decoder.decode()
    } finally { await reader.cancel().catch(() => undefined) }
    if (/<title[^>]*>[^<]*(access denied|just a moment|security check|verify you are human)/i.test(body)) {
      throw new Error('Festival website blocks automated access')
    }
    return { body, url: url.href }
  }
  throw new Error('Too many festival website redirects')
}
