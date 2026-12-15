import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTagProbe, isTagProbe } from './tag-probe.ts'

test('paid probes accept only fixed synthetic examples and retain exact assignment meaning', () => {
  for (const id of ['explicit-karaoke', 'negated-karaoke', 'fundraiser-not-service', 'material-not-community']) {
    assert.ok(isTagProbe(id))
    const fixture = buildTagProbe(id, '2026-12-15T00:00:00.000Z')
    assert.equal(fixture.expectedApproval, id === 'explicit-karaoke')
    assert.ok('proposal' in fixture.request.state)
    assert.equal((fixture.request.state.proposal?.proposed_value as { name: string }).name,
      (fixture.context.related.canonical as { name: string }).name)
    assert.equal(fixture.request.state.fetched_sources.length, 1)
    assert.equal(fixture.request.state.fetched_sources[0].retrieved_at, '2026-12-15T00:00:00.000Z')
    assert.equal(new URL(fixture.request.state.fetched_sources[0].url).hostname, 'example.org')
    assert.match(fixture.request.questions.support_approve_tag.instructions, /publisher evidence/)
  }
  for (const value of [undefined, null, {}, 'constructor', '__proto__', 'arbitrary-live-record']) assert.equal(isTagProbe(value), false)
})
