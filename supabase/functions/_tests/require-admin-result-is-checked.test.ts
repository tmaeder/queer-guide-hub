/**
 * requireAdmin() signals failure by RETURNING a 401/403 Response, not by
 * throwing. A Response object is truthy, so a caller that reads the result as
 * a boolean lets every unauthenticated request through.
 *
 * Two functions did exactly that, both with verify_jwt = false:
 *   complete-entity-location   `!await requireAdmin(req, db).catch(() => false)`
 *   backfill-venue-cities      `const isAdmin = await requireAdmin(...).catch(() => false)`
 * so their webhook-secret check never mattered. The only correct reading is
 * `instanceof Response`.
 *
 * This guard covers every function source. A `.catch(...)` directly on
 * requireAdmin(...) is the boolean shape and is refused; the fixed form maps
 * the result with `.then(r => !(r instanceof Response), () => false)`.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { trimTrailingSlashes } from '../_shared/trim-trailing-slashes.ts'
import { requireAdmin } from '../_shared/supabase-client.ts'

async function* sources(dir: string): AsyncGenerator<string> {
  for await (const e of Deno.readDir(dir)) {
    const p = `${dir}/${e.name}`
    if (e.isDirectory && !e.name.startsWith('.') && e.name !== 'node_modules') yield* sources(p)
    else if (e.isFile && p.endsWith('.ts') && !p.endsWith('.test.ts')) yield p
  }
}

// requireInternalOrAdmin and requireAnyRole return a Response on failure too.
const HELPERS = '(?:requireAdmin|requireInternalOrAdmin|requireAnyRole)'
const BOOLEAN_SHAPES = [
  new RegExp(`${HELPERS}\\([^)]*\\)\\s*\\.catch\\(`),
  new RegExp(`!\\s*await\\s+${HELPERS}\\(`),
]

Deno.test('no function reads an auth helper result as a boolean', async () => {
  const root = trimTrailingSlashes(new URL('..', import.meta.url).pathname)
  const offenders: string[] = []
  let callers = 0
  for await (const p of sources(root)) {
    const src = await Deno.readTextFile(p)
    if (!new RegExp(`${HELPERS}\\(`).test(src)) continue
    callers++
    src.split('\n').forEach((line, i) => {
      if (BOOLEAN_SHAPES.some(re => re.test(line))) offenders.push(`${p.slice(root.length + 1)}:${i + 1}`)
    })
  }
  // Positive control: an empty scan would pass for the wrong reason.
  assert(callers >= 10, `expected to scan many requireAdmin callers, found ${callers}`)
  assertEquals(offenders, [])
})

Deno.test('requireAdmin returns a truthy Response for an unauthenticated request', async () => {
  const req = new Request('https://example.test/fn', { method: 'POST' })
  // No auth header, so requireAdmin answers before it touches the client.
  const client = {} as unknown as Parameters<typeof requireAdmin>[1]
  const result = await requireAdmin(req, client)
  assert(result instanceof Response)
  assertEquals(result.status, 401)
  // The whole defect: this is truthy, so `if (!result)` never rejects.
  assert(Boolean(result))
})
