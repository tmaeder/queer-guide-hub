import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'

Deno.test('festival candidates require membership review despite automatic quality approval', async () => {
  const writes: Array<{ table: string; value: Record<string, unknown> }> = []
  let candidate: Record<string, unknown>
  let handler: (request: Request) => Promise<Response>
  const db = {
    rpc: (name: string) => Promise.resolve({ data: name.includes('candidates') ? [candidate] : {}, error: null }),
    from: (table: string) => ({
      select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }),
      insert: (value: Record<string, unknown>) => { writes.push({ table, value }); return Promise.resolve({ error: null }) },
      update: (value: Record<string, unknown>) => ({ eq: () => { writes.push({ table, value }); return Promise.resolve({ error: null }) } }),
    }),
  }
  const runtime = globalThis as typeof globalThis & { __reviewGateTest?: Record<string, unknown> }
  runtime.__reviewGateTest = {
    parseIngestionCohort: () => undefined,
    getServiceClient: () => db,
    requireInternalOrAdmin: () => null,
    jsonResponse: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
    errorResponse: (message: string, status: number) => new Response(message, { status }),
    corsResponse: () => new Response(),
    withErrorReporting: (_name: string, fn: typeof handler) => fn,
    runPipelineShadow: () => ({}),
    capture: (fn: typeof handler) => { handler = fn },
  }
  const priorShadow = Deno.env.get('JEV_PIPELINE_SHADOW')
  Deno.env.set('JEV_PIPELINE_SHADOW', 'false')
  try {
    const source = await Deno.readTextFile(new URL('./index.ts', import.meta.url))
    const isolated = source.replace(/^import .*\n/gm, '')
      .replace('Deno.serve(', 'globalThis.__reviewGateTest.capture(')
    await import('data:application/typescript,' + encodeURIComponent(
      'const {parseIngestionCohort,getServiceClient,jsonResponse,errorResponse,corsResponse,requireInternalOrAdmin,withErrorReporting,runPipelineShadow}=globalThis.__reviewGateTest;\n' + isolated,
    ))
    for (const [sourceName, verdict, expected] of [
      ['festival-programme', { quality_status: 'passed', auto_publish: true }, 'pending_review'],
      ['festival-programme', {}, 'pending_review'],
      ['festival-programme', { quality_status: 'rejected' }, 'rejected'],
      ['other-source', { quality_status: 'passed', auto_publish: true }, 'approved'],
    ] as const) {
      writes.length = 0
      candidate = { id: 'candidate', source_name: sourceName, entity_type: 'event', target_table: 'events', review_status: 'auto', ai_confidence_score: 1, enriched_data: verdict }
      const response = await handler!(new Request('https://test.invalid', { method: 'POST', body: '{}' }))
      assertEquals(response.status, 200)
      const stagingWrites = writes.filter(write => write.table === 'ingestion_staging')
      assertEquals(stagingWrites.at(-1)?.value.review_status, expected)
      if (expected === 'pending_review') {
        assertEquals(writes.some(write => write.value.review_status === 'approved'), false)
        assertEquals(writes.find(write => write.table === 'review_queue')?.value.review_type, 'festival_programme_membership')
      }
    }
  } finally {
    delete runtime.__reviewGateTest
    if (priorShadow === undefined) Deno.env.delete('JEV_PIPELINE_SHADOW')
    else Deno.env.set('JEV_PIPELINE_SHADOW', priorShadow)
  }
})
