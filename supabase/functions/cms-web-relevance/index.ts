import {
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { knownFeed, publisherFeed, retry } from './retry.ts'
import { check, pageUrl, webLookup } from './discovery.ts'
import { type Item, type Page, verify } from './evidence.ts'

Deno.serve(async (req) => {
  const db = getServiceClient()
  const auth = await requireInternalOrAdmin(req, db)
  if (auth instanceof Response) return auth
  if (req.method !== 'POST') return errorResponse('POST required', 405, req)
  const base = Deno.env.get('EXTRACT_WORKER_URL')?.replace(/\/+$/, '')
  const secret = Deno.env.get('EXTRACT_WORKER_SECRET') ?? Deno.env.get('INTERNAL_INVOKE_SECRET')
  if (!base || !secret) return errorResponse('Extractor unavailable', 503, req)
  const { data, error } = await db.rpc('cms_web_claim')
  if (error) return errorResponse('Claim failed', 500, req)
  let todo = data as Item[]
  const until = Date.now() + 71000
  const pages = new Map<string, Promise<Page>>()
  const hosts = new Set<string>()
  async function extract(url: URL, raw = false) {
    const host = url.hostname.replace(/^www\./, '')
    while (hosts.has(host) && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    if (Date.now() >= until) throw Error('Budget')
    hosts.add(host)
    try {
      // Fresh direct extraction. Search results never enter the evidence evaluator.
      const response = await fetch(base + '/extract', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache, no-store',
          'x-internal-secret': secret,
        },
        body: JSON.stringify({
          url: url.href,
          raw,
          allowedHosts: [host, 'www.' + host],
          render: false,
          crawl: false,
        }),
      })
      if (!response.ok) {
        const details = await response.json().catch(() => null)
        throw Error(details?.error ?? 'Extractor failed')
      }
      const page = await response.json()
      if (page.method !== 'fetch' || !page.finalUrl || !(raw ? page.rawHtml : page.markdown)) {
        throw Error('No direct content')
      }
      if (raw) return { xml: String(page.rawHtml) }
      const event = Array.isArray(page.jsonLd)
        ? page.jsonLd.find((x: Record<string, unknown>) => x?.['@type'] === 'Event')
        : null
      return {
        eventDate: typeof event?.startDate === 'string' ? event.startDate.slice(0, 10) : undefined,
        markdown: page.markdown.slice(0, 60000),
        meta: { title: page.meta?.title },
        finalUrl: page.finalUrl,
      }
    } finally {
      hosts.delete(host)
    }
  }
  function read(url: URL) {
    if (!pages.has(url.href)) {
      pages.set(
        url.href,
        extract(url).then((result) => {
          if (!result.markdown) throw Error('No page')
          return {
            markdown: result.markdown as string,
            meta: result.meta,
            finalUrl: result.finalUrl as string,
            eventDate: result.eventDate,
          }
        }),
      )
    }
    return pages.get(url.href)!
  }
  const feeds = new Map<string, Promise<string>>()
  const feed = (url: URL) => {
    if (!feeds.has(url.href)) {
      feeds.set(
        url.href,
        knownFeed(url) ? publisherFeed(url) : extract(url, true).then((r) => r.xml ?? ''),
      )
    }
    return feeds.get(url.href)!
  }
  const search = webLookup(Deno.env.get('FIRECRAWL_API_KEY'))
  let examined = 0, saved = 0, confirmed = 0, unavailable = 0
  let searching = false
  for (let batch = 0; batch < 5; batch++) {
    if (batch > 0 || !todo.length) {
      const extra = await db.rpc('cms_web_search_claim')
      if (extra.error) return errorResponse('Search claim failed', 500, req)
      todo = extra.data as Item[]
      searching = todo.length > 0
      if (!searching) {
        const pending = await db.rpc('cms_web_retry_claim')
        if (pending.error) return errorResponse('Retry claim failed', 500, req)
        todo = pending.data as Item[]
      }
      if (!todo.length) break
    }
    const results: (Awaited<ReturnType<typeof check>> & { t: string; id: string; lease: string })[] = []
    const consume = async () => {
      while (todo.length && Date.now() < until - 10000) {
        const item = todo.shift()!
        results.push({
          t: item.table,
          id: item.id,
          lease: item.lease,
          ...await (searching
            ? verify({ ...item, links: item.links.flatMap((link) => pageUrl(link) ?? []) }, read)
            : (item.retry ? retry : check)(item, read, feed, search)),
        })
      }
    }
    await Promise.all(Array.from({ length: 6 }, consume))
    if (!results.length) break
    const { data: count, error: failure } = await db.rpc(
      searching ? 'cms_web_search_save' : batch === 0 ? 'cms_web_save' : 'cms_web_retry_save',
      { results },
    )
    if (failure) return errorResponse('Save failed', 500, req)
    examined += results.length
    saved += count
    confirmed += results.filter((r) => r.verdict === 'confirmed').length
    unavailable += results.filter((r) => r.verdict === 'unavailable').length

    // One search budget and one host lock per invocation. Never extend a slow run.
    if (batch === 4 || todo.length || Date.now() >= until - 26000) break
  }
  return jsonResponse(
    {
      examined,
      saved,
      confirmed,
      unavailable,
    },
    200,
    req,
  )
})
