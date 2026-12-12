/**
 * job-runner calls its targets with the service-role bearer and the internal
 * secret, never with a function's own webhook secret. A function adopted onto
 * the job runtime that accepts only its webhook secret answers 401 on every
 * run, and the automation looks broken although nothing in it changed.
 *
 * personality-extract-from-bio was exactly that: it took WEBHOOK_SECRET and
 * nothing else. This guard reads every function a job runtime migration names
 * and requires its source to reach one of the helpers that accept the internal
 * secret.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { trimTrailingSlashes } from '../_shared/trim-trailing-slashes.ts'

// requireAnyRole accepts the internal secret before any role check
// (_shared/supabase-client.ts); story-narrate authenticates through it.
const ACCEPTS_INTERNAL = /\b(requireInternalOrAdmin|requireAdmin|requireAnyRole|hasInternalSecret)\(/

Deno.test('every job runtime target accepts the internal secret', async () => {
  const fnRoot = trimTrailingSlashes(new URL('..', import.meta.url).pathname)
  const migRoot = `${fnRoot}/../migrations`
  const targets = new Set<string>()
  for await (const e of Deno.readDir(migRoot)) {
    if (!e.isFile || !/_job_runtime[a-z_]*\.sql$/.test(e.name)) continue
    const sql = await Deno.readTextFile(`${migRoot}/${e.name}`)
    // ('slug', 'function-name') rows in an adoption VALUES list, and the
    // explicit 'function', '<name>' of a hand adoption. Every function name
    // has a hyphen, which keeps status lists such as ('x', 'running') out.
    for (const m of sql.matchAll(/\(\s*'[a-z0-9_-]+'\s*,\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'/g)) targets.add(m[1])
    for (const m of sql.matchAll(/'function',\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'/g)) targets.add(m[1])
  }
  // Positive control: an empty set would pass for the wrong reason.
  assert(targets.size >= 40, `expected to find many runtime targets, found ${targets.size}`)

  const refused: string[] = []
  const missing: string[] = []
  for (const fn of [...targets].sort()) {
    // Auth may live beside index.ts (source-prideplaces checks it in runtime.ts)
    // or in a shared server the function imports (pipeline-enrich-news is
    // serveEnrichment from _shared/enrichment-driver.ts), so read the
    // function's files and, one level deep, the _shared modules they import.
    let src = ''
    try {
      for await (const f of Deno.readDir(`${fnRoot}/${fn}`)) {
        if (f.isFile && f.name.endsWith('.ts') && !f.name.endsWith('.test.ts')) {
          src += await Deno.readTextFile(`${fnRoot}/${fn}/${f.name}`)
        }
      }
      const shared = new Set(
        [...src.matchAll(/from\s+'\.\.\/_shared\/([a-z0-9/_-]+\.ts)'/g)].map((m) => m[1]),
      )
      // supabase-client.ts DEFINES the helpers; importing it proves nothing.
      shared.delete('supabase-client.ts')
      for (const rel of shared) {
        src += await Deno.readTextFile(`${fnRoot}/_shared/${rel}`).catch(() => '')
      }
    } catch {
      // No source in the repository: its auth cannot be checked, so the
      // runtime must not call it.
      missing.push(fn)
      continue
    }
    if (!ACCEPTS_INTERNAL.test(src)) refused.push(fn)
  }
  assertEquals(missing, [])
  assertEquals(refused, [])
})
