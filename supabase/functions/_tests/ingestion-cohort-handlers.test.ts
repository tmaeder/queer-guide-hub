import { assertEquals, assert } from 'https://deno.land/std@0.168.0/testing/asserts.ts'

const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']
const endpoints = ['pipeline-normalize', 'pipeline-validate', 'pipeline-deduplicate', 'pipeline-quality-score', 'pipeline-review-gate', 'marketplace-relevance']

for (const endpoint of endpoints) {
  Deno.test(`${endpoint}: real handler rejects invalid cohorts and scopes database requests`, async () => {
    const settings: Record<string, string> = {
      SUPABASE_URL: 'https://cohort-db.example.test', SUPABASE_SERVICE_ROLE_KEY: 'fixture-key',
      INTERNAL_INVOKE_SECRET: 'fixture-secret', JEV_PIPELINE_SHADOW: 'false', JEV_MARKETPLACE_RELEVANCE: 'false',
      CF_ACCOUNT_ID: 'fixture-account', CF_AI_API_TOKEN: 'fixture-token', SENTRY_DSN: '',
    }
    const previous = Object.keys(settings).map(key => Deno.env.get(key))
    const savedFetch = globalThis.fetch, savedServe = Deno.serve
    let handler: ((req: Request) => Promise<Response>) | undefined
    let scoped = true, classify = false
    const calls: string[] = []
    let providerCalls = 0
    const targetTable = endpoint === 'marketplace-relevance' ? 'marketplace_listings' : 'news_articles'
    Object.entries(settings).forEach(([key, value]) => Deno.env.set(key, value))
    Object.defineProperty(Deno, 'serve', { configurable: true, writable: true, value: (callback: typeof handler) => { handler = callback } })
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      if (url.pathname.endsWith('/rpc/upsert_api_error')) return new Response('null', { headers: { 'Content-Type': 'application/json' } })
      calls.push(url.pathname)
      const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } })
      if (url.hostname === 'api.cloudflare.com') {
        providerCalls++
        const prompt = body.messages[1].content as string
        const schemaLine = prompt.split('\n').find(line => line.startsWith('Return one JSON object matching this schema: '))
        assert(schemaLine, 'provider must receive the explicit output schema')
        const schema = JSON.parse(schemaLine.slice('Return one JSON object matching this schema: '.length))
        assertEquals(schema.properties.sensitivity_flags.items.properties.category.enum, ['legal', 'medical', 'nsfw'])
        assertEquals(schema.properties.sensitivity_flags.items.properties.severity.enum, ['low', 'medium', 'high'])
        assert(prompt.includes('Use an empty sensitivity_flags array'))
        return json({ result: { response: JSON.stringify({ queer_relevant: true, confidence: 0.95, reasoning: 'Fixture source evidence', suggested_tags: [], sensitivity_flags: [] }) } })
      }
      assertEquals(url.hostname, 'cohort-db.example.test')
      if (url.pathname.endsWith('/ingestion_staging') && method === 'GET') {
        assertEquals(url.searchParams.get('id'), scoped ? `in.(${ids.join(',')})` : null)
        if (scoped) {
          assertEquals(url.searchParams.get('target_table'), `eq.${targetTable}`)
          assert(url.searchParams.getAll('disposition').includes('in.(pending,approved)'))
        }
        return json([])
      }
      if (url.pathname.endsWith('/ingestion_events') && method === 'HEAD') return json([])
      if (url.pathname.endsWith('/rpc/llm_budget_consume')) {
        assertEquals(body.p_n, 0)
        return json({ allowed: true, remaining: 100, spent: 0, cap: 800 })
      }
      if (url.pathname.endsWith('/rpc/reconcile_staging_gate_reviews')) {
        if (scoped) { assert(ids.includes(body.p_staging_id)); assertEquals(body.p_batch, 1) }
        else assertEquals(body.p_staging_id, null)
        return json({ reviews_reconciled: 0 })
      }
      const candidate = endpoint === 'pipeline-review-gate' ? 'pipeline_review_gate_candidates' : 'marketplace_relevance_candidates'
      if (url.pathname.endsWith(`/rpc/${candidate}${scoped ? '_cohort' : ''}`)) {
        if (scoped) {
          assertEquals(body.p_staging_ids, ids)
          if (endpoint === 'pipeline-review-gate') assertEquals(body.p_target_table, targetTable)
        }
        return json(classify ? [{ id: ids[0], source_name: 'fixture', normalized_data: { name: 'Queer book', description: 'Published LGBTQ+ author anthology', tags: [] }, raw_data: {}, updated_at: '2026-11-29T00:00:00Z' }] : [])
      }
      throw new Error(`Unexpected database operation: ${method} ${url.pathname}`)
    }) as typeof fetch
    try {
      await import(`../${endpoint}/index.ts`)
      if (!handler) throw new Error('Handler not registered')
      const request = (body: unknown) => new Request('https://worker.example.test', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': 'fixture-secret' }, body: JSON.stringify(body) })
      for (const invalid of [[], ['not-a-uuid'], Array(11).fill(ids[0])]) {
        const response = await handler(request({ targetTable, staging_ids: invalid }))
        assertEquals(response.status, 400)
        assertEquals(calls.length, 0, 'invalid scope must fail before selecting staging rows or calling a provider')
      }
      const bounded = await handler(request({ targetTable, staging_ids: ids, batch_size: 2 }))
      assertEquals(bounded.status, 200)
      assert(calls.length > 0)
      calls.length = 0
      scoped = false
      assertEquals((await handler(request({ batch_size: 2 }))).status, 200)
      assert(calls.length > 0, 'ordinary source calls keep their existing selector')
      if (endpoint === 'marketplace-relevance') {
        scoped = true; classify = true
        const response = await handler(request({ targetTable, staging_ids: ids, dry_run: true }))
        assertEquals(response.status, 200)
        const result = await response.json()
        assertEquals(result.items_failed, 0)
        assertEquals(result.legacy_previews[0].decision, 'approve')
        assertEquals(providerCalls, 1)
      }
    } finally {
      globalThis.fetch = savedFetch
      Object.defineProperty(Deno, 'serve', { configurable: true, writable: true, value: savedServe })
      Object.keys(settings).forEach((key, i) => previous[i] === undefined ? Deno.env.delete(key) : Deno.env.set(key, previous[i]!))
    }
  })
}
