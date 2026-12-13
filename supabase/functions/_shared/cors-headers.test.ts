import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { getCorsHeaders } from './supabase-client.ts'

// classify-relevance-backfill called getCorsHeaders() without a request on
// every response, so every run (success path included) threw and returned 500.
Deno.test('getCorsHeaders without a request answers with no allowed origin', () => {
  assertEquals(getCorsHeaders()['Access-Control-Allow-Origin'], '')
})
