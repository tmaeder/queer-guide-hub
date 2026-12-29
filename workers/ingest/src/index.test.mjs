import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker from './index.ts'

const VEC = Array.from({ length: 1024 }, () => 0.5)

/** Run POST /drain against a fake PostgREST and report what was written. */
async function run(t, { venues, stored, storedStatus = 200, touchStatus = 201, path = '/drain', body = {} }) {
  t.mock.method(console, 'error', () => {})
  const embeddedTexts = []
  const writes = []
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rpc/get_stale_embeddings')) {
      return Response.json(venues.map((v) => ({ table_name: 'venues', id: v.id })))
    }
    if (url.pathname.endsWith('/content_embeddings')) {
      if (init.method === 'POST') {
        const rows = JSON.parse(init.body)
        writes.push(rows)
        return new Response(null, { status: 'embedding' in rows[0] ? 201 : touchStatus })
      }
      assert.equal(url.searchParams.get('embedding'), 'not.is.null')
      assert.equal(url.searchParams.get('content_type'), 'eq.venue')
      return storedStatus === 200 ? Response.json(stored) : new Response('down', { status: storedStatus })
    }
    if (url.pathname.endsWith('/venues')) return Response.json(venues)
    throw new Error(`unexpected request ${url}`)
  })
  const env = {
    SUPABASE_URL: 'https://db.invalid',
    SUPABASE_SERVICE_KEY: 'key',
    INGEST_TOKEN: 'token',
    EMBED_CACHE: { get: async () => null, put: async () => {} },
    INGEST_STATE: {},
    AI: {
      run: async (_model, { text }) => {
        embeddedTexts.push(...text)
        return { data: text.map(() => VEC) }
      },
    },
  }
  const res = await worker.fetch(
    new Request(`https://ingest.invalid${path}`, {
      method: 'POST',
      headers: { 'X-QG-Token': 'token' },
      body: JSON.stringify(body),
    }),
    env,
    {},
  )
  return { result: await res.json(), embeddedTexts, writes: writes.flat() }
}

const venue = (id, name, extra = {}) => ({ id, name, city: 'Berlin', slug: id, ...extra })
const text = (name) => `${name}. City: Berlin`

test('an unchanged text only gets a new date and metadata, never a vector', async (t) => {
  const { result, embeddedTexts, writes } = await run(t, {
    venues: [venue('a', 'Alte Bar', { featured: true })],
    stored: [{ content_id: 'a', content_text: text('Alte Bar') }],
  })
  assert.deepEqual(result, { claimed: 1, embedded: 0, unchanged: 1, missing: 0, failed: 0 })
  assert.deepEqual(embeddedTexts, [])
  assert.equal(writes.length, 1)
  assert.equal('embedding' in writes[0], false)
  assert.equal(writes[0].metadata.featured, true)
  assert.ok(writes[0].updated_at)
})

test('a changed text and a row without a stored vector are embedded', async (t) => {
  const { result, embeddedTexts, writes } = await run(t, {
    venues: [venue('a', 'Alte Bar'), venue('b', 'Neuer Name'), venue('c', 'Ohne Vektor')],
    stored: [
      { content_id: 'a', content_text: text('Alte Bar') },
      { content_id: 'b', content_text: text('Alter Name') },
    ],
  })
  assert.deepEqual(result, { claimed: 3, embedded: 2, unchanged: 1, missing: 0, failed: 0 })
  assert.deepEqual(embeddedTexts, [text('Neuer Name'), text('Ohne Vektor')])
  assert.deepEqual(writes.filter((w) => w.embedding).map((w) => w.content_id), ['b', 'c'])
})

test('a failed lookup embeds everything instead of trusting a stale vector', async (t) => {
  const { result, writes } = await run(t, {
    venues: [venue('a', 'Alte Bar')], stored: [], storedStatus: 500,
  })
  assert.equal(result.embedded, 1)
  assert.equal(result.unchanged, 0)
  assert.ok(writes[0].embedding)
})

test('a failed date write is reported and does not stop the other rows', async (t) => {
  const { result } = await run(t, {
    venues: [venue('a', 'Alte Bar'), venue('b', 'Neuer Name')],
    stored: [{ content_id: 'a', content_text: text('Alte Bar') }],
    touchStatus: 500,
  })
  assert.deepEqual(result, { claimed: 2, embedded: 1, unchanged: 0, missing: 0, failed: 1 })
})

test('an explicit re-embed ignores the stored text', async (t) => {
  const { embeddedTexts, writes } = await run(t, {
    venues: [venue('a', 'Alte Bar')],
    stored: [{ content_id: 'a', content_text: text('Alte Bar') }],
    path: '/reembed-one',
    body: { table: 'venues', id: 'a' },
  })
  assert.deepEqual(embeddedTexts, [text('Alte Bar')])
  assert.ok(writes[0].embedding)
})
