/**
 * Anonymous proxies to partner APIs must bound what a caller can make us
 * fetch, and must never splice caller text into an upstream URL unencoded:
 * get-pexels-images put `page` raw into Pexels/Unsplash URLs that carry our
 * API keys, so `1&per_page=80` added its own query parameters.
 * Comments are stripped so prose about a rule can't satisfy it.
 */
import { assert } from 'https://deno.land/std@0.224.0/assert/mod.ts'

const code = async (f: string) =>
  (await Deno.readTextFile(new URL(`../${f}/index.ts`, import.meta.url)))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')

Deno.test('limit/guests/page are bounded integers', async () => {
  for (const [f, re] of [
    ['activity-search', /limit = boundedInt\(limit, 12, 50\)/],
    ['travel-deals', /limit = boundedInt\(limit, 10, 50\)/],
    ['hotel-search', /limit = boundedInt\(limit, 12, 50\)/],
    ['hotel-search', /guests = boundedInt\(guests, 2, 20\)/],
    ['get-pexels-images', /const page = boundedInt\(rawPage, 1, 50\)/],
  ] as const) {
    assert(re.test(await code(f)), `${f}: missing ${re}`)
  }
})

Deno.test('no raw page interpolation into upstream URLs', async () => {
  const s = await code('get-pexels-images')
  assert(!/page = 1 \}/.test(s), 'page must not default straight from the body')
  assert(/&page=\$\{page\}/.test(s), 'expected the URL to use the bounded page')
})

Deno.test('activity-search encodes category in the partner link', async () => {
  const s = await code('activity-search')
  assert(/&category=\$\{encodeURIComponent\(category\)\}/.test(s))
  assert(!/&category=\$\{category\}/.test(s))
})

Deno.test('resolve-origin-airport range-checks and keeps missing as missing', async () => {
  const s = await code('resolve-origin-airport')
  assert(/Math\.abs\(latitude\) > 90/.test(s) && /Math\.abs\(longitude\) > 180/.test(s))
  assert(/v == null \|\| v === '' \? NaN/.test(s), "Number(null) is 0 — a missing coordinate must not become 0,0")
})
