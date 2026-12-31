import {
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { check, webLookup } from './discovery.ts'
import { type Item, type Page } from './evidence.ts'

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
  const todo = data as Item[]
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
        await response.body?.cancel()
        throw Error('Extractor failed')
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
    if (!feeds.has(url.href)) feeds.set(url.href, extract(url, true).then((r) => r.xml ?? ''))
    return feeds.get(url.href)!
  }
  const search = webLookup(Deno.env.get('FIRECRAWL_API_KEY'))
  const results = []
  while (todo.length && Date.now() < until) {
    const rows = await Promise.all(
      todo.splice(0, 6).map(async (item) => ({
        t: item.table,
        id: item.id,
        lease: item.lease,
        ...await check(item, read, feed, search),
      })),
    )
    results.push(...rows)
  }
  const { data: saved, error: failure } = await db.rpc('cms_web_save', { results })
  if (failure) return errorResponse('Save failed', 500, req)
  return jsonResponse(
    {
      examined: results.length,
      saved,
      confirmed: results.filter((r) => r.verdict === 'confirmed').length,
      unavailable: results.filter((r) => r.verdict === 'unavailable').length,
    },
    200,
    req,
  )
})
