import {
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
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
  const todo = data as Item[]
  const until = Date.now() + 71000
  const pages = new Map<string, Promise<Page>>()
  const hosts = new Set<string>()
  async function fetchPage(url: URL): Promise<Page> {
    const host = url.hostname.replace(/^www\./, '')
    while (hosts.has(host) && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    if (Date.now() >= until) throw Error('Budget')
    hosts.add(host)
    try {
      // A new extraction per batch. Never use search, stored pages, render or crawl.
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
      if (page.method !== 'fetch' || !page.markdown || !page.finalUrl) throw Error('No direct content')
      return {
        markdown: page.markdown.slice(0, 60000),
        meta: { title: page.meta?.title },
        finalUrl: page.finalUrl,
      }
    } finally {
      hosts.delete(host)
    }
  }
  function read(url: URL) {
    if (!pages.has(url.href)) pages.set(url.href, fetchPage(url))
    return pages.get(url.href)!
  }
  const results = []
  while (todo.length && Date.now() < until) {
    const rows = await Promise.all(
      todo.splice(0, 6).map(async (item) => ({
        t: item.table,
        id: item.id,
        lease: item.lease,
        ...await verify(item, read),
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
