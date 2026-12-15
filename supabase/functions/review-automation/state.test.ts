import test from 'node:test'
import assert from 'node:assert/strict'
import { buildQuestions, type Context } from './policy.ts'

function publicState(request: ReturnType<typeof buildQuestions>) {
  assert.ok('current_record' in request.state)
  return request.state
}

const context: Context = {
  item: { queue_type: 'quality-city', title: 'Public proposal', risk: 'safety', meta: { issue_code: 'DESCRIPTION',
    details: { account_id: 'PRIVATE_ACCOUNT', text: 'PRIVATE_SUBMISSION' }, submitted_by: 'PRIVATE_ACCOUNT' } },
  record: { name: 'Public city', description: 'Access is limited to the ground floor; upper floors require stairs.',
    account_id: 'PRIVATE_ACCOUNT', website: 'https://example.org/city' },
  proposal: { field: 'description', proposed_value: { value: 'Limited ground-floor access.',
    issues: ['accessibility_qualification'], account_id: 'PRIVATE_ACCOUNT', metadata: { password: 'PRIVATE_CREDENTIAL' } },
    citations: [{ url: 'https://example.org/access', quote: 'Upper floors require stairs.', user_id: 'PRIVATE_ACCOUNT' }] },
  related: { location: { city: 'Public city', country: 'Example', account_id: 'PRIVATE_ACCOUNT' },
    publisher_sources: [{ source_url: 'https://example.org/access', captured: { description: 'Public source', account_id: 'PRIVATE_ACCOUNT' } }],
    private_account: { name: 'PRIVATE_ACCOUNT' } },
  research: { description: 'PRIVATE_GENERATED_RESEARCH', user_id: 'PRIVATE_ACCOUNT' },
  candidates: [{ id: 'approve', action: 'approve', explanation: 'Apply exact public proposal', payload: {} }],
  urls: [], input_hash: 'PRIVATE_INTERNAL_HASH',
}
const evidence = [{ url: 'https://example.org/access', retrieved_at: '2026-10-30T00:00:00Z', text: 'The ground floor is accessible. Upper floors require stairs.' }]

test('actual Review question builder forwards explicit public facts and qualifications, never arbitrary nested metadata/research', () => {
  const request = buildQuestions(context, evidence)
  const json = JSON.stringify(request)
  assert.doesNotMatch(json, /PRIVATE_|account_id|submitted_by|user_id|password|prior_research/)
  assert.equal(publicState(request).current_record?.description, context.record?.description)
  assert.equal(publicState(request).fetched_sources[0].text, evidence[0].text)
  assert.equal(publicState(request).issue.meta?.issue_code, 'DESCRIPTION')
  assert.deepEqual(publicState(request).proposal?.citations, [{ url: 'https://example.org/access', quote: 'Upper floors require stairs.' }])
  assert.equal(publicState(request).state_version, 'jev-review-public-state-v3')
})

test('structural integrity evidence is rebuilt from the sanitized proposal instead of forwarding a raw JSON text escape hatch', () => {
  const c = { ...context, item: { queue_type: 'milestone-review', title: 'Historical detector proposal' }, candidates: [{
    id: 'reject', action: 'reject' as const, explanation: 'Close invalid uncertainty detector', payload: { integrity_rule: 'uncertainty_without_replacement' },
  }] }
  const request = buildQuestions(c, [{ ...evidence[0], kind: 'proposal_integrity', text: JSON.stringify(context) }])
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE_|prior_research/)
  assert.match(publicState(request).fetched_sources[0].text, /uncertainty_without_replacement/)
  assert.match(publicState(request).fetched_sources[0].text, /Upper floors require stairs/)
})

test('projection omits credential/private destinations and refuses excessive known structure without truncating text', () => {
  const c = { ...context, record: { website: 'https://user:secret@example.org', source_url: 'http://169.254.169.254/latest', description: 'x'.repeat(18001) } }
  assert.throws(() => buildQuestions(c, evidence), /exceeds bounds/)
  c.record.description = 'Public qualification'
  const request = buildQuestions(c, evidence)
  assert.deepEqual(publicState(request).current_record, { description: 'Public qualification' })
  assert.throws(() => buildQuestions({ ...context, proposal: { issues: Array(129).fill('qualification') } }, evidence), /exceeds bounds/)
  assert.throws(() => buildQuestions({ ...context, proposal: { field: 'website', proposed_value: { value: 'https://example.org/private?access_token=PRIVATE_CREDENTIAL' } } }, evidence), /unsupported URL/)
})

test('long nested source captures are bounded, visibly incomplete, and retain concluding qualifications', () => {
  const request = buildQuestions({ ...context, proposal: {
    source_content: { normalized: { content: 'ARTICLE START ' + 'public text '.repeat(3000) + ' END: venue remains unconfirmed', account_id: 'PRIVATE_ACCOUNT' } },
  } }, evidence)
  const source = publicState(request).proposal?.source_content as { normalized: { content: string } }
  assert.equal(source.normalized.content.length, 18000)
  assert.match(source.normalized.content, /^ARTICLE START/)
  assert.match(source.normalized.content, /Source text omitted/)
  assert.match(source.normalized.content, /END: venue remains unconfirmed$/)
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE_ACCOUNT/)
  assert.match(request.questions.support.instructions, /absence from an excerpt is not evidence of absence/)
})

test('proposed replacements and values are never excerpted as source captures', () => {
  for (const key of ['value', 'replacement']) {
    assert.throws(() => buildQuestions({ ...context, proposal: {
      proposed_value: { [key]: 'x'.repeat(18001) },
    } }, evidence), /Review public text exceeds bounds/)
  }
})

test('tag assignment retains exact canonical meaning and saved publisher evidence through the actual question builder', () => {
  const request = buildQuestions({
    ...context, item: { queue_type: 'tags', title: 'Karaoke', risk: 'integrity' },
    proposal: { field: 'tags', source_url: 'https://example.org/venue',
      proposed_value: { canonical_id: 'canonical-tag', name: 'Karaoke', quote: 'Karaoke every Thursday.',
        source: 'Unverified proposal; verify fetched evidence', reporter_email: 'PRIVATE_REPORTER' },
      metadata: { account_id: 'PRIVATE_ACCOUNT' } },
    related: { canonical: { id: 'canonical-tag', name: 'Karaoke', description: 'Singing with recorded accompaniment.',
      editorial_reviewer: 'PRIVATE_REVIEWER' } },
    candidates: [{ id: 'approve_tag', action: 'approve', explanation: 'Assign existing Karaoke tag with explicit publisher evidence.',
      payload: { tag_id: 'canonical-tag' } }],
  }, [{ url: 'https://example.org/venue', retrieved_at: '2026-12-15T00:00:00Z', text: 'Example venue hosts karaoke every Thursday.' }])
  const state = publicState(request)
  assert.equal(state.proposal?.field, 'tags')
  assert.equal(state.proposal?.source_url, 'https://example.org/venue')
  assert.deepEqual(state.proposal?.proposed_value, { canonical_id: 'canonical-tag', name: 'Karaoke',
    quote: 'Karaoke every Thursday.', source: 'Unverified proposal; verify fetched evidence' })
  assert.deepEqual((state.related as { canonical: unknown }).canonical,
    { id: 'canonical-tag', name: 'Karaoke', description: 'Singing with recorded accompaniment.' })
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE_|reporter_email|editorial_reviewer/)
  assert.match(request.questions.support_approve_tag.instructions, /explicit publisher evidence/)
})
