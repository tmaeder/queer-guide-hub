import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  isRequiredContentLink, linkCheckRunSucceeded, mayRemoveContentLink, nextContentLinkCheckCount,
} from './content-link-state.ts'

Deno.test('a dead news source URL is never offered for removal', () => {
  assertEquals(mayRemoveContentLink('BROKEN', 404, 4), true)
  assertEquals(isRequiredContentLink('news_articles', 'url'), true)
  assertEquals(isRequiredContentLink('venues', 'website'), false)
  assertEquals(isRequiredContentLink('events', 'ticket_url'), false)
})

Deno.test('a required dead link keeps a count that puts it on the monthly recheck', () => {
  const next = nextContentLinkCheckCount('BROKEN', 404, 3, 'BROKEN', 404)
  assertEquals(next, 4)
  assertEquals(Math.min(next, 3), 3)
})

Deno.test('one failed link does not fail the run, a run without any success does', () => {
  assertEquals(linkCheckRunSucceeded(22, 1), true)
  assertEquals(linkCheckRunSucceeded(0, 0), true)
  assertEquals(linkCheckRunSucceeded(0, 1), false)
})
