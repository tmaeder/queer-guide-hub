import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import {
  applySemanticEventTimeGaps,
  semanticEventTimeGapHours,
  semanticOnlyEventIds,
} from './event-semantic-occurrence.ts'
import { decideCandidate, DEDUP_REGISTRY } from './dedup-engine.ts'

const prior = { start_date: '2027-02-27T22:00:00Z', date_status: 'confirmed', event_type: 'other' }

Deno.test('semantic-only recurring events with distinct publisher receipts and months-apart dates are not matches', () => {
  for (
    const [title, type, start, priorDate, score] of [
      ['Gayties', 'party', '2027-04-24T23:00:00+02:00', prior.start_date, 0.984],
      ['Gayties', 'party', '2027-06-19T23:00:00+02:00', prior.start_date, 0.984],
      ['Gayties', 'party', '2027-07-31T23:00:00+02:00', prior.start_date, 0.984],
      ['#HRDR', 'fetish', '2027-06-26T23:00:00+02:00', '2027-04-17T21:00:00Z', 0.964],
      ['#HRDR', 'fetish', '2027-10-16T23:00:00+02:00', '2027-04-17T21:00:00Z', 0.964],
      ['#HRDR', 'fetish', '2027-12-19T23:00:00+01:00', '2027-04-17T21:00:00Z', 0.964],
    ] as const
  ) {
    const gap = semanticEventTimeGapHours(
      { title, event_type: type, dates: { start } },
      { ...prior, start_date: priorDate },
      'current-occurrence',
      ['earlier-occurrence'],
    )
    assertEquals(gap! > 48, true)
    // The GayBasel source itself emits 'other' until reviewed. Months-apart
    // dates must also be distinguished before the category is corrected.
    assertEquals(
      semanticEventTimeGapHours(
        { title, event_type: 'other', dates: { start } },
        { ...prior, start_date: priorDate },
        'current-occurrence',
        ['earlier-occurrence'],
      )! > 48,
      true,
    )
    const verdict = decideCandidate(DEDUP_REGISTRY.event, [{
      entity_id: 'earlier',
      match_type: 'semantic',
      score,
      time_diff_hours: gap,
    }])
    assertEquals(verdict.decision, 'unique')
    assertEquals(verdict.guardsFired, ['time>48h'])
  }
})

Deno.test('same exact publisher edition remains a candidate even if dates have changed', () => {
  const incoming = { event_type: 'party', start_date: '2027-07-31T23:00:00+02:00' }
  for (const receipts of [['same'], ['other', 'same'], [], [null]]) {
    const gap = semanticEventTimeGapHours(incoming, prior, 'same', receipts)
    assertEquals(gap, null)
    assertEquals(
      decideCandidate(DEDUP_REGISTRY.event, [{
        entity_id: 'edition',
        match_type: 'semantic',
        score: .984,
        time_diff_hours: gap,
      }]).decision,
      'merge_candidate',
    )
  }
})

Deno.test('overlapping multi-day aliases and missing festival duration remain eligible', () => {
  const a = { event_type: 'festival', start_date: '2027-06-01', end_date: '2027-06-07' }
  const b = { event_type: 'festival', start_date: '2027-06-06', end_date: '2027-06-08', date_status: 'confirmed' }
  assertEquals(semanticEventTimeGapHours(a, b, 'alias-a', ['alias-b']), 0)
  assertEquals(semanticEventTimeGapHours({ ...a, end_date: null }, b, 'alias-a', ['alias-b']), null)
  assertEquals(
    semanticEventTimeGapHours({ ...a, start_date: '2028-06-01', end_date: '2028-06-07' }, b, 'alias-a', ['alias-b'])! >
      48,
    true,
  )
})

Deno.test('uncertain, invalid or overlapping session dates do not veto', () => {
  const same = { event_type: 'party', start_date: '2027-02-27T23:00:00+01:00' }
  assertEquals(semanticEventTimeGapHours(same, prior, 'a', ['b']), 0)
  for (
    const patch of [
      { date_status: 'projected' },
      { start_date_precision: 'month' },
      { start_date: '2027-07-31T23:00:00' },
      { start_date: '2027-02-30T23:00:00+01:00' },
      { end_date: '2027-01-01' },
    ]
  ) {
    assertEquals(semanticEventTimeGapHours({ ...same, ...patch }, prior, 'a', ['b']), null)
  }
  assertEquals(
    semanticEventTimeGapHours(
      { ...same, start_date: '2027-07-31T23:00:00+02:00' },
      { ...prior, event_type: 'festival' },
      'a',
      ['b'],
    ),
    null,
  )
  assertEquals(
    semanticEventTimeGapHours(
      { event_type: 'other', title: 'Example Festival', start_date: '2027-02-20' },
      prior,
      'a',
      ['b'],
    ),
    null,
  )
  assertEquals(semanticEventTimeGapHours({ event_type: 'other', start_date: '2027-03-05' }, prior, 'a', ['b']), 0)
})

Deno.test('hydration attaches temporal evidence only to semantic-only candidates, allowing a real match to win', () => {
  const raw = [
    { entity_id: 'earlier', match_type: 'semantic', score: .984 },
    { entity_id: 'same-occurrence', match_type: 'title_venue', score: .88, time_diff_hours: 0 },
    { entity_id: 'same-occurrence', match_type: 'semantic', score: .98 },
  ]
  assertEquals(semanticOnlyEventIds(raw), ['earlier'])
  const hydrated = applySemanticEventTimeGaps(
    raw,
    { event_type: 'other', start_date: '2027-07-31T23:00:00+02:00' },
    'current',
    [
      { id: 'earlier', ...prior },
    ],
    [{ event_id: 'earlier', source_entity_id: 'previous' }],
  )
  assertEquals(hydrated[0].time_diff_hours! > 48, true)
  assertEquals(hydrated.slice(1), raw.slice(1))
  const result = decideCandidate(DEDUP_REGISTRY.event, hydrated)
  assertEquals(result.matchId, 'same-occurrence')
  assertEquals(result.guardsFired, ['time>48h'])
})
