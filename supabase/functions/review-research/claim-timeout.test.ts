import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { CLAIM_TIMEOUT_SKIPS, escalateClaimTimeout, isStatementTimeout } from './claim-timeout.ts'

Deno.test('recognises the claim timeout and nothing else', () => {
  assertEquals(isStatementTimeout('claim_admin_review_research_jobs: canceling statement due to statement timeout'), true)
  assertEquals(isStatementTimeout('claim_admin_review_research_jobs: permission denied'), false)
})

Deno.test('skips until five timeouts in a row, then fails', () => {
  const skip = { skipped: 'claim_timeout' }
  assertEquals(escalateClaimTimeout([]), false)
  assertEquals(escalateClaimTimeout(Array(CLAIM_TIMEOUT_SKIPS - 1).fill(skip)), false)
  assertEquals(escalateClaimTimeout(Array(CLAIM_TIMEOUT_SKIPS).fill(skip)), true)
  // A successful run in between resets the streak.
  assertEquals(escalateClaimTimeout([skip, skip, { examined: 4 }, skip, skip, skip]), false)
})
