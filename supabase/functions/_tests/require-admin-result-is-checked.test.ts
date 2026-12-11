/**
 * requireAdmin, requireInternalOrAdmin and requireAnyRole (from
 * _shared/supabase-client.ts) return the caller's context on success and an
 * error Response on failure. A Response is truthy, so reading the result as a
 * boolean admits every caller:
 *
 *   if (!await requireAdmin(req, db).catch(() => false)) return 401   // never rejects
 *
 * On a function with verify_jwt = false that is an open endpoint. It shipped in
 * complete-entity-location and backfill-venue-cities, both cron-driven writers.
 *
 * Every call must either be returned directly or be assigned to a variable that
 * is then checked with `instanceof Response`.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { trimTrailingSlashes } from '../_shared/trim-trailing-slashes.ts'

const HELPERS = /\b(requireAdmin|requireInternalOrAdmin|requireAnyRole)\s*\(/g
const IMPORTS_SHARED =
  /import\s*\{[^}]*\b(?:requireAdmin|requireInternalOrAdmin|requireAnyRole)\b[^}]*\}\s*from\s*['"][./]*_shared\/supabase-client\.ts['"]/

/** Blank comments (keeping line numbers) so prose cannot satisfy or trip the check. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
}

/** Call sites whose result is not returned or checked with instanceof Response. */
export function uncheckedCalls(src: string): number[] {
  const code = stripComments(src)
  if (!IMPORTS_SHARED.test(code)) return []
  const bad: number[] = []
  for (const m of code.matchAll(HELPERS)) {
    const at = m.index!
    const lineStart = code.lastIndexOf('\n', at - 1) + 1
    const linePrefix = code.slice(lineStart, at)
    if (/\bfunction\s*$/.test(linePrefix) || /\bimport\b/.test(linePrefix)) continue
    // The statement so far: back to the previous `;`, `{` or `}`, or to the
    // start of the line unless that line continues the one before it.
    let lineFrom = lineStart
    while (lineFrom > 0) {
      const prevStart = code.lastIndexOf('\n', lineFrom - 2) + 1
      const prev = code.slice(prevStart, lineFrom - 1).trim()
      const cur = code.slice(lineFrom, code.indexOf('\n', lineFrom) === -1 ? code.length : code.indexOf('\n', lineFrom)).trim()
      if (/^(?:[?:.]|&&|\|\|)/.test(cur) || /(?:[=(?:,]|&&|\|\|)$/.test(prev)) lineFrom = prevStart
      else break
    }
    const stmtStart = Math.max(lineFrom, code.lastIndexOf(';', at - 1) + 1, code.lastIndexOf('{', at - 1) + 1, code.lastIndexOf('}', at - 1) + 1)
    const stmt = code.slice(stmtStart, at)
    if (/^\s*return\s+(?:await\s+)?$/.test(stmt)) continue
    // The last declarator (`const db = x, auth = await …` declares two).
    const assigned = [...stmt.matchAll(/(?:^|,)\s*(?:(?:const|let|var)\s+)?(\w+)\s*=(?![=>])/g)].pop()
    // The value may only flow through await / a ternary into the variable.
    let flow = assigned ? stmt.slice(assigned.index! + assigned[0].length) : ''
    for (let prev = ''; prev !== flow;) { prev = flow; flow = flow.replace(/\([^()]*\)/g, '') }
    const direct = assigned && !/[!&|,]/.test(flow.replace(/[!=]==?/g, ''))
    if (direct) {
      const name = assigned[1]
      const rest = code.slice(at, at + 1500)
      if (new RegExp(`\\b${name}\\s+instanceof\\s+Response\\b`).test(rest)) continue
    }
    bad.push(code.slice(0, at).split('\n').length)
  }
  return bad
}

Deno.test('the auth helpers are never read as a boolean', async () => {
  const root = trimTrailingSlashes(new URL('..', import.meta.url).pathname)
  const offenders: string[] = []
  let scanned = 0
  const walk = async (dir: string) => {
    for await (const e of Deno.readDir(dir)) {
      const path = `${dir}/${e.name}`
      if (e.isDirectory) {
        if (e.name !== 'node_modules') await walk(path)
      } else if (e.name.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(e.name)) {
        const src = await Deno.readTextFile(path)
        if (IMPORTS_SHARED.test(stripComments(src))) scanned++
        for (const line of uncheckedCalls(src)) offenders.push(`${path.slice(root.length + 1)}:${line}`)
      }
    }
  }
  await walk(root)
  // Positive control: an empty walk would also report no offenders.
  assert(scanned >= 150, `only ${scanned} files import the auth helpers; the scan is not seeing the tree`)
  assertEquals(offenders, [], `auth result read as a boolean (check it with instanceof Response):\n${offenders.join('\n')}`)
})

const imp = "import { requireAdmin, requireInternalOrAdmin } from '../_shared/supabase-client.ts'\n"

Deno.test('uncheckedCalls flags boolean reads', () => {
  assertEquals(uncheckedCalls(imp + "if (!await requireAdmin(req, db).catch(() => false)) return x\n").length, 1)
  assertEquals(uncheckedCalls(imp + "const ok = await requireAdmin(req, db).catch(() => false)\nif (!ok) return x\n").length, 1)
  assertEquals(uncheckedCalls(imp + "if (!secret && !await requireAdmin(req, db)) return x\n").length, 1)
  assertEquals(uncheckedCalls(imp + "const ok = secret || await requireAdmin(req, db)\nif (ok instanceof Response) return ok\n").length, 1)
})

Deno.test('uncheckedCalls accepts checked or returned results', () => {
  assertEquals(uncheckedCalls(imp + "const auth = await requireInternalOrAdmin(req, db);\nif (auth instanceof Response) return auth;\n"), [])
  assertEquals(uncheckedCalls(imp + "const gate = post\n  ? await requireInternalOrAdmin(req, db)\n  : await requireAdmin(req, db);\nif (gate instanceof Response) return gate;\n"), [])
  assertEquals(uncheckedCalls(imp + "if (!s) {\n  const auth = await requireAdmin(req, db).catch(() => errorResponse('x', 401, req))\n  if (auth instanceof Response) return auth\n}\n"), [])
  assertEquals(uncheckedCalls(imp + "const db = getServiceClient(), auth = await requireInternalOrAdmin(req, db)\nif (auth instanceof Response) return auth\n"), [])
  assertEquals(uncheckedCalls(imp + "function f() { return requireAdmin(req, db) }\n"), [])
  // A local function with the same name is not the shared helper.
  assertEquals(uncheckedCalls("async function requireAdmin() { return true }\nif (!await requireAdmin()) return x\n"), [])
})
