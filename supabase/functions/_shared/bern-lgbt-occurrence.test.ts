import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { applyBernIcalTimeGaps, createBernIcalLoader } from './bern-lgbt-occurrence.ts'
import { applySemanticEventTimeGaps } from './event-semantic-occurrence.ts'
import { decideCandidate, DEDUP_REGISTRY } from './dedup-engine.ts'

const source = 'agenda-bern-lgbt'
const url = (date: string) => `https://bern.lgbt/agenda/veranstaltung/queerup-radio-2-${date}/ical/`
const uid = { '2027-01-24': 3356, '2027-01-31': 3357, '2027-02-07': 3358, '2027-02-14': 3359, '2027-02-21': 3360, '2027-02-28': 3361 }
const ics = (date: string, id: number, end = '210000') => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `UID:${id}@bern.lgbt`,
  `DTSTART;TZID=Europe/Zurich:${date.replace(/-/g, '')}T190000`,
  `DTEND;TZID=Europe/Zurich:${date.replace(/-/g, '')}T${end}`,
  'SUMMARY:QueerUp Radio', 'END:VEVENT', 'END:VCALENDAR',
].join('\r\n')
const incoming = (date: string) => ({
  title: 'QueerUp Radio', event_type: 'other',
  dates: { start: `${date}T18:00:00.000Z`, end: `${date}T20:00:00.000Z` },
  metadata: { url: url(date), source, origin: 'llm_page' },
})
const prior = (date: string) => ({
  id: 'old', title: 'QueerUp Radio', event_type: 'other', date_status: 'confirmed',
  start_date: `${date}T18:00:00+00:00`, end_date: null,
})
const receipt = (date: string) => ({
  event_id: 'old', source_entity_id: `llm-queerup-radio-${date}`, source_url: url(date),
})
const raw = [{ entity_id: 'old', match_type: 'semantic', score: .9715 }]
const fixtureLoader = (u: string) => {
  const date = Object.keys(uid).find(d => u === url(d)) as keyof typeof uid | undefined
  return Promise.resolve(date ? ics(date, uid[date]) : null)
}

Deno.test('exact distinct Bern radio exports exclude the three weekly wrong matches, with old missing ends', async () => {
  for (const [a, b] of [
    ['2027-02-07', '2027-01-24'], ['2027-02-14', '2027-01-31'], ['2027-02-28', '2027-02-21'],
  ]) {
    const before = applySemanticEventTimeGaps(raw, incoming(a), `llm-queerup-radio-${a}`, [prior(b)], [receipt(b)])
    assertEquals(decideCandidate(DEDUP_REGISTRY.event, before).decision, 'merge_candidate')
    const after = await applyBernIcalTimeGaps(before, incoming(a), source, `llm-queerup-radio-${a}`, [prior(b)], [receipt(b)], fixtureLoader)
    assertEquals(decideCandidate(DEDUP_REGISTRY.event, after).decision, 'unique')
    assertEquals(decideCandidate(DEDUP_REGISTRY.event, after).guardsFired, ['time>48h'])
  }
})
Deno.test('same occurrence, exact same source identity, different publisher and copied receipts remain candidates', async () => {
  let reads = 0
  const load = async (u: string) => { reads++; return await fixtureLoader(u) }
  const a = '2027-02-28', b = '2027-02-21'
  const context = incoming(a)
  for (const [publisher, id, rows] of [
    [source, 'same', [{ ...receipt(b), source_entity_id: 'same' }]],
    ['other-publisher', 'new', [receipt(b)]],
    [source, 'new', []],
    [source, 'new', [receipt(b), { ...receipt(a), event_id: 'old' }]],
  ] as const) {
    assertEquals(await applyBernIcalTimeGaps(raw, context, publisher, id, [prior(b)], [...rows], load), raw)
  }
  assertEquals(await applyBernIcalTimeGaps(raw, context, source, 'new', [prior(a)], [receipt(a)], load), raw)
  assertEquals(reads, 0)
})
Deno.test('wrong host/path, date precision, projected, festival and programme records make no source reads', async () => {
  let reads = 0
  const a = incoming('2027-02-28'), b = prior('2027-02-21'), r = receipt('2027-02-21')
  const load = async (u: string) => { reads++; return await fixtureLoader(u) }
  for (const patch of [
    { metadata: {url: 'https://bern.lgbt.example/agenda/veranstaltung/queerup-radio-2-2027-02-28/ical/'} },
    { metadata: {url: 'https://bern.lgbt/agenda/'} },
    { metadata: {url: url('2027-02-28'), date_status: 'projected'} },
    { dates: {start:'2027-02-28'} },
    { event_type: 'festival' },
    { parent_event_id: 'festival-parent' },
    { festival_id: 'festival' },
  ]) assertEquals(await applyBernIcalTimeGaps(raw, {...a, ...patch}, source, 'new', [b], [r], load), raw)
  assertEquals(await applyBernIcalTimeGaps(raw, a, source, 'new', [{...b, parent_event_id:'parent'}], [r], load), raw)
  assertEquals(await applyBernIcalTimeGaps(raw, a, source, 'new', [b], [{...r, source_url:url('2027-02-21').replace('queerup-radio-2','unrelated')}], load), raw)
  assertEquals(reads, 0)
})
Deno.test('changed start/end, reused UID, malformed export, timeout and multiple components retain human review', async () => {
  const a = incoming('2027-02-28'), b = prior('2027-02-21'), r = receipt('2027-02-21')
  const goodA = ics('2027-02-28', 3361), goodB = ics('2027-02-21', 3360)
  for (const oldBody of [
    null, 'upstream error', ics('2027-02-21', 3361),
    goodB.replace('T190000','T180000'), goodB.replace('DTEND','X-DTEND'),
    goodB.replace('SUMMARY:','RRULE:FREQ=WEEKLY\r\nSUMMARY:'),
    goodB.replace('SUMMARY:','STATUS:CANCELLED\r\nSUMMARY:'),
    goodB + goodB,
  ]) {
    assertEquals(await applyBernIcalTimeGaps(raw, a, source, 'new', [b], [r], async u => u === url('2027-02-28') ? goodA : oldBody), raw)
  }
  assertEquals(await applyBernIcalTimeGaps(raw, a, source, 'new', [{ ...b, start_date:'2027-02-21T18:30:00Z' }], [r], fixtureLoader), raw)
  assertEquals(await applyBernIcalTimeGaps(raw, a, source, 'new', [{ ...b, end_date:'2027-02-23T20:00:00Z' }], [r], fixtureLoader), raw)
  assertEquals(await applyBernIcalTimeGaps(raw, a, source, 'new', [b], [r], async () => { throw Error('fetch timeout') }), raw)
})
Deno.test('deterministic candidates and a real same-occurrence candidate survive', async () => {
  const a = incoming('2027-02-28'), b = prior('2027-02-21'), r = receipt('2027-02-21')
  const candidates = [...raw,
    { entity_id: 'same', match_type: 'title_venue', score: .88, time_diff_hours: 0 },
    { entity_id: 'same', match_type: 'semantic', score: .98 },
  ]
  const after = await applyBernIcalTimeGaps(candidates, a, source, 'new', [b], [r], fixtureLoader)
  assertEquals(decideCandidate(DEDUP_REGISTRY.event, after).matchId, 'same')
  assertEquals(after.slice(1), candidates.slice(1))
  const deterministic = [...raw, { entity_id:'old', match_type:'title_venue', score:.88, time_diff_hours:0 }]
  assertEquals(await applyBernIcalTimeGaps(deterministic, a, source, 'new', [b], [r], fixtureLoader), deterministic)
})
Deno.test('batch loader reuses receipts and never exceeds its budget', async () => {
  let reads = 0
  const load = createBernIcalLoader(async () => { reads++; return 'fixture' })
  await Promise.all([load('same'), load('same')])
  assertEquals(reads, 1)
  for (let i=0; i<20; i++) await load('other' + i)
  assertEquals(reads, 12)
  assertEquals(await load('exhausted'), null)
})
