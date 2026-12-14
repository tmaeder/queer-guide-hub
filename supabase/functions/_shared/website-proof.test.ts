import { assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import {
  checkWebsite,
  fileHasCode,
  metaHasCode,
  safeHttpsUrl,
  sameSiteHost,
  wellKnownUrl,
} from './website-proof.ts'

const CODE = 'qg-0123456789abcdef01234567'

Deno.test('safeHttpsUrl upgrades http and adds a missing scheme', () => {
  assertEquals(safeHttpsUrl('http://Example.org/page')?.href, 'https://example.org/page')
  assertEquals(safeHttpsUrl('example.org')?.href, 'https://example.org/')
  assertEquals(safeHttpsUrl(' https://www.example.org/x ')?.href, 'https://www.example.org/x')
})

Deno.test('safeHttpsUrl refuses private, local and odd targets', () => {
  for (const raw of [
    'https://localhost/',
    'https://localhost./',
    'https://foo.localhost/',
    'https://printer.local/',
    'https://db.internal/',
    'https://127.0.0.1/',
    'https://10.0.0.5/',
    'https://2130706433/',
    'https://0x7f000001/',
    'https://[::1]/',
    'https://intranet/',
    'https://user:pw@example.org/',
    'https://example.org:8443/',
    'https://example.org\\@evil.example/',
    'ftp://example.org/',
    'javascript:alert(1)',
    '',
  ]) {
    assertEquals(safeHttpsUrl(raw), null, raw)
  }
})

Deno.test('sameSiteHost allows the same host and its www variant only', () => {
  assertEquals(sameSiteHost('example.org', 'www.example.org'), true)
  assertEquals(sameSiteHost('www.example.org', 'example.org'), true)
  assertEquals(sameSiteHost('example.org', 'example.org'), true)
  assertEquals(sameSiteHost('example.org', 'evil.org'), false)
  assertEquals(sameSiteHost('example.org', 'shop.example.org'), false)
  assertEquals(sameSiteHost('example.org', 'example.org.evil.org'), false)
})

Deno.test('metaHasCode reads the tag in either attribute order and case', () => {
  assertEquals(metaHasCode(`<head><meta name="queerguide-verification" content="${CODE}"></head>`, CODE), true)
  assertEquals(metaHasCode(`<META CONTENT='${CODE}' NAME='QueerGuide-Verification' />`, CODE), true)
  assertEquals(metaHasCode(`<meta\n  content="${CODE}"\n  name=queerguide-verification>`, CODE), true)
  assertEquals(metaHasCode(`<meta name="description" content="${CODE}">`, CODE), false)
  assertEquals(metaHasCode(`<meta name="queerguide-verification" content="qg-other">`, CODE), false)
  assertEquals(metaHasCode(`<p>${CODE}</p>`, CODE), false)
})

Deno.test('metaHasCode reads only real attributes of tags in the head', () => {
  const tag = `<meta name="queerguide-verification" content="${CODE}">`
  // an attribute value that spells out the attributes
  assertEquals(
    metaHasCode(`<head><meta data-x=" content=${CODE} name=queerguide-verification" content="x"></head>`, CODE),
    false,
  )
  // first occurrence of an attribute wins
  assertEquals(
    metaHasCode(`<head><meta name="description" name="queerguide-verification" content="${CODE}"></head>`, CODE),
    false,
  )
  assertEquals(metaHasCode(`<head><!-- ${tag} --></head>`, CODE), false)
  assertEquals(metaHasCode(`<head><script>document.write('${tag}')</script></head>`, CODE), false)
  assertEquals(metaHasCode(`<head><template>${tag}</template></head>`, CODE), false)
  assertEquals(metaHasCode(`<head><noscript>${tag}</noscript></head>`, CODE), false)
  assertEquals(metaHasCode(`<head><style>/* ${tag} */</style></head>`, CODE), false)
  assertEquals(metaHasCode(`<head><title>${tag}</title></head>`, CODE), false)
  assertEquals(metaHasCode(`<html><head><title>x</title></head><body>${tag}</body></html>`, CODE), false)
  assertEquals(metaHasCode(`<html>${tag}<body>hello</body></html>`, CODE), true)
  assertEquals(metaHasCode(`<html><head>${tag}</head></html>`, CODE), true)
})

Deno.test('codes compare case-insensitively', () => {
  assertEquals(metaHasCode(`<meta name="queerguide-verification" content="${CODE.toUpperCase()}">`, CODE), true)
  assertEquals(fileHasCode(`${CODE.toUpperCase()}\n`, CODE), true)
  assertEquals(
    metaHasCode(`<meta name="queerguide-verification" content="${CODE}">`, CODE.toUpperCase()),
    true,
  )
  assertEquals(fileHasCode(`${CODE}\n`, CODE.toUpperCase()), true)
})

Deno.test('fileHasCode accepts the code on any line, trimmed', () => {
  assertEquals(fileHasCode(`${CODE}\n`, CODE), true)
  assertEquals(fileHasCode(`other\r\n  ${CODE}  \r\n`, CODE), true)
  assertEquals(fileHasCode(`x${CODE}`, CODE), false)
  assertEquals(fileHasCode('', CODE), false)
})

Deno.test('wellKnownUrl keeps www and drops the path', () => {
  assertEquals(
    wellKnownUrl(new URL('https://www.example.org/de/home?x=1')),
    'https://www.example.org/.well-known/queerguide-verification.txt',
  )
})

type Route = { status: number; body?: string; location?: string; type?: string }
function fakeFetch(routes: Record<string, Route>, seen: string[] = []) {
  return (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    seen.push(url)
    if (init?.redirect !== 'manual') throw new Error('redirects must be manual')
    const route = routes[url]
    if (!route) return Promise.reject(new TypeError('network error'))
    const headers = new Headers()
    if (route.location) headers.set('location', route.location)
    headers.set('content-type', route.type ?? 'text/html; charset=utf-8')
    return Promise.resolve(new Response(route.body ?? '', { status: route.status, headers }))
  }
}

Deno.test('checkWebsite finds the meta tag on the listing page', async () => {
  const fetchFn = fakeFetch({
    'https://example.org/home': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
  })
  assertEquals(await checkWebsite('http://example.org/home', CODE, fetchFn), 'meta')
})

Deno.test('checkWebsite falls back to the well-known file', async () => {
  const fetchFn = fakeFetch({
    'https://example.org/': { status: 200, body: '<html></html>' },
    'https://example.org/.well-known/queerguide-verification.txt': {
      status: 200,
      body: `${CODE}\n`,
      type: 'text/plain; charset=utf-8',
    },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, fetchFn), 'file')
})

Deno.test('checkWebsite only accepts the file at its exact path, as plain text', async () => {
  const redirected = fakeFetch({
    'https://example.org/': { status: 200, body: '<html></html>' },
    'https://example.org/.well-known/queerguide-verification.txt': { status: 302, location: '/uploads/proof.txt' },
    'https://example.org/uploads/proof.txt': { status: 200, body: CODE, type: 'text/plain' },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, redirected), 'not_found')
  const html = fakeFetch({
    'https://example.org/': { status: 200, body: '<html></html>' },
    'https://example.org/.well-known/queerguide-verification.txt': { status: 200, body: `${CODE}\n` },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, html), 'not_found')
  const htmlAsText = fakeFetch({
    'https://example.org/': { status: 200, body: '<html></html>' },
    'https://example.org/.well-known/queerguide-verification.txt': {
      status: 200,
      body: `<html><body>\n${CODE}\n</body></html>`,
      type: 'text/plain',
    },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, htmlAsText), 'not_found')
})

Deno.test('checkWebsite reads the meta tag only on the listing page itself', async () => {
  const fetchFn = fakeFetch({
    'https://example.org/home': { status: 302, location: '/elsewhere' },
    'https://example.org/elsewhere': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
    'https://example.org/.well-known/queerguide-verification.txt': { status: 404 },
  })
  assertEquals(await checkWebsite('https://example.org/home', CODE, fetchFn), 'not_found')
  const slash = fakeFetch({
    'https://example.org/home': { status: 301, location: '/home/' },
    'https://example.org/home/': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
  })
  assertEquals(await checkWebsite('https://example.org/home', CODE, slash), 'meta')
})

Deno.test('checkWebsite reports not_found when both answer without the code', async () => {
  const fetchFn = fakeFetch({
    'https://example.org/': { status: 200, body: '<html></html>' },
    'https://example.org/.well-known/queerguide-verification.txt': { status: 404 },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, fetchFn), 'not_found')
})

Deno.test('checkWebsite reports fetch_failed when nothing answers', async () => {
  assertEquals(await checkWebsite('https://example.org/', CODE, fakeFetch({})), 'fetch_failed')
})

Deno.test('checkWebsite refuses an unsafe website without fetching', async () => {
  const seen: string[] = []
  assertEquals(await checkWebsite('https://127.0.0.1/', CODE, fakeFetch({}, seen)), 'unsafe_url')
  assertEquals(seen.length, 0)
})

Deno.test('checkWebsite follows a www redirect but not one to another host', async () => {
  const ok = fakeFetch({
    'https://example.org/': { status: 301, location: 'https://www.example.org/' },
    'https://www.example.org/': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, ok), 'meta')

  const seen: string[] = []
  const evil = fakeFetch(
    {
      'https://example.org/': { status: 302, location: 'https://evil.org/' },
      'https://evil.org/': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
      'https://example.org/.well-known/queerguide-verification.txt': { status: 302, location: 'http://127.0.0.1/' },
    },
    seen,
  )
  assertEquals(await checkWebsite('https://example.org/', CODE, evil), 'fetch_failed')
  const hosts = seen.map((u) => new URL(u).hostname)
  assertEquals(hosts.some((h) => h === 'evil.org'), false)
  assertEquals(hosts.some((h) => h === '127.0.0.1'), false)
})

Deno.test('checkWebsite refuses a same-host redirect to an unsafe URL', async () => {
  const seen: string[] = []
  const fetchFn = fakeFetch(
    {
      'https://example.org/': { status: 302, location: 'https://example.org:8443/' },
      'https://example.org:8443/': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
      'https://example.org/.well-known/queerguide-verification.txt': { status: 404 },
    },
    seen,
  )
  assertEquals(await checkWebsite('https://example.org/', CODE, fetchFn), 'not_found')
  assertEquals(seen.some((u) => u.includes(':8443')), false)
})

Deno.test('checkWebsite stops after three redirects', async () => {
  const loop = fakeFetch({
    'https://example.org/': { status: 302, location: '/a' },
    'https://example.org/a': { status: 302, location: '/b' },
    'https://example.org/b': { status: 302, location: '/c' },
    'https://example.org/c': { status: 302, location: '/d' },
    'https://example.org/d': { status: 200, body: `<meta name="queerguide-verification" content="${CODE}">` },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, loop), 'fetch_failed')
})

Deno.test('checkWebsite reads at most 256 KB of the page', async () => {
  const padded = 'x'.repeat(300 * 1024) + `<meta name="queerguide-verification" content="${CODE}">`
  const fetchFn = fakeFetch({
    'https://example.org/': { status: 200, body: padded },
    'https://example.org/.well-known/queerguide-verification.txt': { status: 404 },
  })
  assertEquals(await checkWebsite('https://example.org/', CODE, fetchFn), 'not_found')
})

Deno.test('checkWebsite stops reading an endless body at 256 KB', async () => {
  const chunk = new TextEncoder().encode('x'.repeat(16 * 1024))
  const endless = (input: string | URL | Request) => {
    if (String(input) !== 'https://example.org/') return Promise.resolve(new Response('', { status: 404 }))
    const body = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(chunk) })
    return Promise.resolve(new Response(body, { status: 200 }))
  }
  const started = Date.now()
  assertEquals(await checkWebsite('https://example.org/', CODE, endless, 2000), 'not_found')
  assertEquals(Date.now() - started < 1000, true)
})

Deno.test('checkWebsite gives up after the timeout', async () => {
  const hang = (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const abort = () => reject(new DOMException('aborted', 'AbortError'))
      if (init?.signal?.aborted) abort()
      init?.signal?.addEventListener('abort', abort)
    })
  assertEquals(await checkWebsite('https://example.org/', CODE, hang, 20), 'fetch_failed')
})
