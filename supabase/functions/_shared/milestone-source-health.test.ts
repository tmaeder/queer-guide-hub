import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  classifyMilestoneSourceStatus,
  detectMilestoneDateEvidence,
  probeMilestoneSource,
} from './milestone-source-health.ts'

Deno.test('source status distinguishes dead, blocked and rate-limited responses', () => {
  assertEquals(classifyMilestoneSourceStatus(200), 'healthy')
  assertEquals(classifyMilestoneSourceStatus(301), 'redirected')
  assertEquals(classifyMilestoneSourceStatus(403), 'blocked')
  assertEquals(classifyMilestoneSourceStatus(429), 'rate_limited')
  assertEquals(classifyMilestoneSourceStatus(404), 'missing')
})

Deno.test('blocked source is never classified as missing', async () => {
  const fetchImpl = (() => Promise.resolve(new Response('', { status: 403 }))) as typeof fetch
  const result = await probeMilestoneSource('https://example.com/source', { fetchImpl })
  assertEquals(result.healthState, 'blocked')
  assertEquals(result.httpStatus, 403)
})

Deno.test('date evidence respects stored precision', () => {
  const page = '<p>The event began on 28 June 1969 in New York.</p>'
  assertEquals(detectMilestoneDateEvidence(page, '1969-01-01', 'year'), true)
  assertEquals(detectMilestoneDateEvidence(page, '1969-06-01', 'month'), true)
  assertEquals(detectMilestoneDateEvidence(page, '1969-06-28', 'day'), true)
  assertEquals(detectMilestoneDateEvidence(page, '1969-07-01', 'month'), false)
})
