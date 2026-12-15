import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { corsResponse, getCorsHeaders } from './supabase-client.ts'

// classify-relevance-backfill called getCorsHeaders() without a request on
// every response, so every run (success path included) threw and returned 500.
Deno.test('getCorsHeaders without a request answers with no allowed origin', () => {
  assertEquals(getCorsHeaders()['Access-Control-Allow-Origin'], '')
})

Deno.test('review mutation preflight permits PATCH and its authenticated request headers', () => {
  const req = new Request('https://example.test/functions/v1/search-intelligence/suggestions/example', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://queer.guide',
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,apikey,content-type,x-client-info',
    },
  })
  const response = corsResponse(req)
  assertEquals(response.status, 200)
  assertEquals(response.headers.get('Access-Control-Allow-Origin'), 'https://queer.guide')
  const methods = response.headers.get('Access-Control-Allow-Methods')?.split(/,\s*/)
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    assertEquals(methods?.includes(method), true, `${method} preflight was blocked`)
  }
  const headers = response.headers.get('Access-Control-Allow-Headers')?.split(/,\s*/)
  for (const header of ['authorization', 'apikey', 'content-type', 'x-client-info']) {
    assertEquals(headers?.includes(header), true)
  }
})

Deno.test('mutation CORS retains origin restrictions', () => {
  for (const origin of ['https://untrusted.example', 'https://queer.guide.untrusted.example', 'null']) {
    const response = corsResponse(new Request('https://example.test', {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PATCH' },
    }))
    assertEquals(response.headers.get('Access-Control-Allow-Origin'), '')
    assertEquals(response.headers.get('Vary'), 'Origin')
  }
})
