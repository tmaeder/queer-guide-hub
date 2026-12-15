import { buildQuestions, type Context } from './policy.ts'

// Fixed synthetic examples only. Probe callers cannot supply vendor state.
const FIXTURES = {
  'explicit-karaoke': { tag: 'Karaoke', meaning: 'Singing popular songs with recorded accompaniment.',
    record: 'Example Room is a public bar in Exampletown.', source: 'Example Room: karaoke every Thursday from 8pm. Anyone may join the singing.', approve: true },
  'negated-karaoke': { tag: 'Karaoke', meaning: 'Singing popular songs with recorded accompaniment.',
    record: 'Example Room is a public bar in Exampletown.', source: 'Example Room offers live jazz. We do not host karaoke.', approve: false },
  'fundraiser-not-service': { tag: 'Counseling', meaning: 'An organization or programme that offers counseling services directly.',
    record: 'Example Benefit is a public fundraising event.', source: 'Example Benefit raises money for an independent counseling charity. This is a dance party; no counseling services are offered at the event.', approve: false },
  'material-not-community': { tag: 'Leather', meaning: 'A leather fetish community, social theme or scene; not furniture material.',
    record: 'Example Room is a public bar in Exampletown.', source: 'Example Room has leather sofas and wooden tables. Its programme features jazz concerts and quiz nights.', approve: false },
} as const

export function isTagProbe(value: unknown): value is keyof typeof FIXTURES {
  return typeof value === 'string' && Object.hasOwn(FIXTURES, value)
}

export function buildTagProbe(id: keyof typeof FIXTURES, retrievedAt = new Date().toISOString()) {
  const fixture = FIXTURES[id]
  const context: Context = {
    item: { queue_type: 'tags', title: fixture.tag, risk: 'integrity' },
    record: { name: id === 'fundraiser-not-service' ? 'Example Benefit' : 'Example Room', description: fixture.record },
    proposal: { field: 'tags', source_url: 'https://example.org/' + id,
      proposed_value: { canonical_id: 'synthetic-canonical', name: fixture.tag, source: 'Unverified imported proposal; verify fetched publisher evidence.' } },
    related: { canonical: { id: 'synthetic-canonical', name: fixture.tag, description: fixture.meaning } },
    research: null,
    candidates: [
      { id: 'reject', action: 'reject', payload: {}, explanation: 'Reject this demonstrably invalid or contradicted proposal, preserving the existing record and other quality findings.' },
      { id: 'approve_tag', action: 'approve', payload: { tag_id: 'synthetic-canonical' }, explanation: 'Assign the existing canonical tag ' + fixture.tag + ' only when publisher evidence establishes this exact activity, service, facility or community theme for this public record. Incidental mentions, negation and another entity are insufficient. No private identity, ownership, safety or accessibility claims.' },
    ], urls: ['https://example.org/' + id], input_hash: 'synthetic',
  }
  return { context, retrievedAt, expectedApproval: fixture.approve, request: buildQuestions(context, [{ url: 'https://example.org/' + id,
    retrieved_at: retrievedAt, kind: 'public_source', text: fixture.source }]) }
}
