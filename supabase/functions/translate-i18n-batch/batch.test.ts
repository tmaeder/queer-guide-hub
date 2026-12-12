// A batch the model answers with unparseable text used to fail whole, write
// nothing, and be selected again on the next run: marketplace title targets
// for ar/de/ja/ko/ru sat at 173-275 consecutive failures. These pin the split:
// the good strings get through, the string that breaks the batch is isolated,
// and a thrown call is not mistaken for a bad string.

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { buildUserMessage, extractJson, parseNumbered, translateIsolating } from './batch.ts'

const POISON = 'XXL Dildo "The Javelin Black'

/** Fake model: translates by prefixing "T:", fails to produce JSON whenever
 * the batch contains a poison string, and counts calls. */
function fakeModel(poison: Set<string>) {
  let calls = 0
  const call = async (msg: string): Promise<string> => {
    calls++
    const input = JSON.parse(msg.slice(msg.indexOf('{'))) as Record<string, string>
    if (Object.values(input).some((s) => poison.has(s))) return 'Sorry, here are the translations: {"1": "broken'
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(input)) out[k] = `T:${v}`
    return '```json\n' + JSON.stringify(out) + '\n```'
  }
  return { call, calls: () => calls }
}

const build = (subset: string[]) => buildUserMessage('de', 'titles', subset)

Deno.test('a clean batch is one call and every string comes back by position', async () => {
  const m = fakeModel(new Set())
  const sources = ['a', 'b', 'c']
  const r = await translateIsolating(sources, build, m.call, { deadline: Date.now() + 60_000 })
  assertEquals(m.calls(), 1)
  assertEquals([...r.translations.entries()], [[0, 'T:a'], [1, 'T:b'], [2, 'T:c']])
  assertEquals(r.untranslatable, [])
  assertEquals(r.error, null)
})

Deno.test('one poison string is isolated and the other 19 are translated', async () => {
  const sources = Array.from({ length: 20 }, (_, i) => `title ${i}`)
  sources[13] = POISON
  const m = fakeModel(new Set([POISON]))
  const r = await translateIsolating(sources, build, m.call, { deadline: Date.now() + 60_000 })
  assertEquals(r.untranslatable, [13])
  assertEquals(r.translations.size, 19)
  assert(!r.translations.has(13))
  assertEquals(r.translations.get(14), 'T:title 14')
  // Bisection, not one call per string.
  assert(m.calls() <= 11, `expected at most 11 calls, got ${m.calls()}`)
})

Deno.test('a thrown call is an error, not an untranslatable string', async () => {
  const call = async () => {
    throw new Error('timeout')
  }
  const r = await translateIsolating(['a', POISON], build, call, { deadline: Date.now() + 60_000 })
  assertEquals(r.error, 'timeout')
  assertEquals(r.untranslatable, [])
  assertEquals(r.translations.size, 0)
})

Deno.test('splitting stops at the deadline and leaves the rest unmarked', async () => {
  let t = 0
  const m = fakeModel(new Set(['p1', 'p2']))
  const now = () => t
  const call = async (msg: string) => {
    t += 1000
    return await m.call(msg)
  }
  const sources = ['p1', 'x', 'y', 'p2']
  const r = await translateIsolating(sources, build, call, { deadline: 1500, now })
  // The whole batch fails, the first half runs and fails, then time is up:
  // nothing is recorded as untranslatable on a run cut short.
  assertEquals(m.calls(), 2)
  assertEquals(r.untranslatable, [])
  assertEquals(r.deferred.sort(), [0, 1, 2, 3])
})

Deno.test('numbered prompt never puts a source string in a JSON key', () => {
  const msg = buildUserMessage('de', 'titles', [POISON, 'b'])
  const obj = JSON.parse(msg.slice(msg.indexOf('{')))
  assertEquals(Object.keys(obj), ['1', '2'])
  assertEquals(obj['1'], POISON)
})

Deno.test('parseNumbered reads by number and ignores blanks', () => {
  assertEquals(parseNumbered('{"2":"zwei","1":"eins"}', 2), ['eins', 'zwei'])
  assertEquals(parseNumbered('{"1":"  "}', 2), [null, null])
  assertEquals(parseNumbered('no json here', 1), null)
  assertEquals(parseNumbered('["a"]', 1), null)
})

Deno.test('extractJson skips braces inside strings', () => {
  assertEquals(extractJson('Here: {"1": "a } b", "2": "{c"} trailing'), { '1': 'a } b', '2': '{c' })
  assertEquals(extractJson('{"1": "a \\" } quote"}'), { '1': 'a " } quote' })
  assertEquals(extractJson('{broken {"1":"ok"}'), { '1': 'ok' })
})

// Wiring in index.ts, read with comments stripped (the comments quote the
// phrases being checked).
const INDEX = (await Deno.readTextFile(new URL('./index.ts', import.meta.url)))
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

Deno.test('index.ts uses the numbered batch and records isolated strings', () => {
  assert(INDEX.includes('await translateIsolating('), 'translateIsolating is not called')
  assert(INDEX.includes('buildUserMessage(body.locale, noun, subset)'), 'numbered prompt is not used')
  assert(/status: 'expired',\s*expires_at: expiresAt,/.test(INDEX), 'untranslatable rows are not recorded')
  assert(
    INDEX.includes(".in('status', ['pending', 'approved', 'rejected', 'expired'])"),
    'the skip filter does not read recorded strings',
  )
  assert(/if \(e\.status === 'rejected'\) return sameSource/.test(INDEX))
  assert(/return sameSource && \(e\.expires_at === null \|\| \(e\.expires_at as string\) > nowIso\)/.test(INDEX))
  // A run that isolated a string has made progress and must not report 502.
  assert(
    INDEX.includes('if (res.error && translatedAt.size === 0 && untranslatable.length === 0) {'),
    'a run that made progress still fails',
  )
  assert(!/translated\[/.test(INDEX), 'translations are still looked up by source text')
})
