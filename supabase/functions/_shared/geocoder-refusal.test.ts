import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { geocoderRefusal, refusalReason } from './geocoder-refusal.ts'

// The statuses that actually appeared on prod drive these cases: the live
// failure was `Reverse geocoding HTTP 403` five times in one run.
Deno.test('403 is endpoint-level — the live prod failure', () => {
  assertEquals(geocoderRefusal(403), 'endpoint')
})

Deno.test('429 is endpoint-level, not a per-row fault', () => {
  // "too fast" is about us, not about this coordinate.
  assertEquals(geocoderRefusal(429), 'endpoint')
})

Deno.test('auth and payment refusals are endpoint-level', () => {
  assertEquals(geocoderRefusal(401), 'endpoint')
  assertEquals(geocoderRefusal(402), 'endpoint')
})

Deno.test('5xx is endpoint-level — a busy upstream is not one row failing', () => {
  for (const s of [500, 502, 503, 504]) {
    assertEquals(geocoderRefusal(s), 'endpoint', `HTTP ${s}`)
  }
})

// This is the case that would be easy to get wrong, and getting it wrong
// would abort a whole batch over one unmappable coordinate.
Deno.test('404 is ROW-level: no place at these coordinates is a real answer', () => {
  assertEquals(geocoderRefusal(404), 'row')
})

Deno.test('malformed-input 4xx stays ROW-level', () => {
  assertEquals(geocoderRefusal(400), 'row')
  assertEquals(geocoderRefusal(422), 'row')
})

Deno.test('the reason names the abort so a block is never silent', () => {
  assertStringIncludes(refusalReason(403), '403')
  assertStringIncludes(refusalReason(403), 'batch aborted')
  // A row-level reason must NOT claim the batch was aborted.
  assertEquals(refusalReason(404).includes('batch aborted'), false)
})

// A behavioural test of a pure helper cannot see an UNWIRED call site: the
// classifier can be perfect and `pipeline-geo-validate` can still throw on
// every non-200. Assert the wiring, over comment-stripped source — the
// function's own header quotes the old `if (!res.ok) throw` shape verbatim,
// so an unstripped search passes while the statement is gone.
Deno.test('pipeline-geo-validate WIRES the classifier and breaks the loop', async () => {
  const raw = await Deno.readTextFile(
    new URL('../pipeline-geo-validate/index.ts', import.meta.url),
  )
  const code = raw
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n')

  assertStringIncludes(code, "from '../_shared/geocoder-refusal.ts'")
  assertStringIncludes(code, "geocoderRefusal(resp.status) === 'endpoint'")
  // It must BREAK, not merely record — recording and continuing is the defect.
  assertStringIncludes(code, 'endpointRefusal = refusalReason(resp.status)')
  const idx = code.indexOf("geocoderRefusal(resp.status) === 'endpoint'")
  assertStringIncludes(code.slice(idx, idx + 320), 'break')
  // A refusal may never be reported as success.
  assertStringIncludes(code, '!endpointRefusal')
  // Reported as its own key, not folded into `errors`.
  assertStringIncludes(code, 'endpoint_refusal: endpointRefusal')
  // The selector must be ordered, or already-fresh rows can eat the batch.
  assertStringIncludes(code, "order('updated_at'")
})
