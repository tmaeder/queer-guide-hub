import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { getPage, SOURCE_ORIGIN } from './parse.ts'

const env = (name: string) => ({ EXTRACT_WORKER_URL: 'https://extract.queer.guide', EXTRACT_WORKER_SECRET: 'test-secret' })[name]

Deno.test('blocked public source uses authenticated host-restricted extraction', async () => {
  let calls = 0
  const fetcher: typeof fetch = async (input, init) => {
    calls++
    if (calls === 1) return new Response('Forbidden', { status: 403 })
    assertEquals(String(input), 'https://extract.queer.guide/extract')
    const request = init as { headers?: HeadersInit; body?: string }
    assertEquals(new Headers(request?.headers).get('X-Internal-Secret'), 'test-secret')
    assertEquals(JSON.parse(String(request?.body)), {
      url: SOURCE_ORIGIN + '/', raw: true, render: false, allowedHosts: ['www.lavenderatlas.com'],
    })
    return Response.json({ finalUrl: SOURCE_ORIGIN + '/', rawHtml: '<html>source</html>' })
  }
  assertEquals(await getPage(SOURCE_ORIGIN + '/', fetcher, env), '<html>source</html>')
  assertEquals(calls, 2)
})

Deno.test('off-source receipts and missing extraction configuration fail closed', async () => {
  const fetcher: typeof fetch = async input => String(input).includes('/extract')
    ? Response.json({ finalUrl: 'https://other.example/', rawHtml: 'unexpected' })
    : new Response('Forbidden', { status: 403 })
  await assertRejects(() => getPage(SOURCE_ORIGIN + '/', fetcher, env), Error, 'Invalid Lavender Atlas extraction receipt')
  await assertRejects(() => getPage(SOURCE_ORIGIN + '/', fetcher, () => undefined), Error, 'internal extraction unavailable')
  await assertRejects(() => getPage('https://other.example/', fetcher, env), Error, 'Unexpected Lavender Atlas URL')
})

Deno.test('healthy source uses direct HTML and permanent absence stays a failure', async () => {
  assertEquals(await getPage(SOURCE_ORIGIN + '/', async () => new Response('<html>ok</html>', {
    headers: { 'Content-Type': 'text/html' },
  }), env), '<html>ok</html>')
  let calls = 0
  await assertRejects(() => getPage(SOURCE_ORIGIN + '/', async () => {
    calls++
    return new Response('', { status: 404 })
  }, env), Error, 'HTTP 404')
  assertEquals(calls, 1)
})
