// An unchanged news item that was already rejected is skipped before it is stored.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import { writeToStaging, type SourceAdapter } from './source-adapter.ts'

const adapter: SourceAdapter = {
  name: 'rss-news',
  entityType: 'news_article',
  fetch: () => Promise.resolve([]),
  normalize: (raw) => ({ entityType: 'news_article', sourceId: raw.sourceId, sourceName: 'x', name: 't', metadata: {} }),
  getSourceId: (raw) => raw.sourceId,
}
const items = ['a', 'b'].map((sourceId) => ({ sourceId, data: { title: sourceId, content: 'text', excerpt: null } }))

async function run(answer: { data: unknown; error: { message: string } | null }, targetTable = 'news_articles') {
  const inserted: string[] = []
  const calls: Record<string, unknown>[] = []
  const client = {
    rpc: (_fn: string, args: Record<string, unknown>) => { calls.push(args); return Promise.resolve(answer) },
    from: () => ({
      insert: (rows: { source_entity_id: string }[]) => {
        inserted.push(...rows.map((r) => r.source_entity_id))
        return Promise.resolve({ error: null })
      },
    }),
  } as unknown as SupabaseClient
  let skipped = 0
  const written = await writeToStaging(client, adapter, items, {
    batchSize: 10, targetTable, onSettledSkipped: (n) => { skipped = n },
  })
  return { inserted, calls, skipped, written }
}

Deno.test('a settled item is not stored; the others are', async () => {
  const r = await run({ data: [{ source_entity_id: 'a', rejections: 20 }], error: null })
  assertEquals([r.inserted, r.skipped, r.written], [['b'], 1, 1])
  assertEquals(r.calls[0].p_items, items.map((i) => ({ id: i.sourceId, ...i.data })))
})

Deno.test('an unreadable answer skips nothing', async () => {
  const r = await run({ data: null, error: { message: 'timeout' } })
  assertEquals([r.inserted, r.skipped], [['a', 'b'], 0])
})

Deno.test('other targets are not asked', async () => {
  assertEquals((await run({ data: [], error: null }, 'milestones')).calls.length, 0)
})
