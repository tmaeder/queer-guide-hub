// requireAdmin / requireInternalOrAdmin / requireAnyRole return
// `Promise<AdminContext | Response>`. On failure the value is an error
// Response, and a Response object is truthy. So any boolean read of the result
// (`!await requireAdmin(...)`, `if (await requireAdmin(...))`, `x && ...`, or
// `.catch(() => false)` followed by a truthiness test) treats a rejected caller
// as authorised. complete-entity-location and backfill-venue-cities both shipped
// that way with verify_jwt = false, which left them open to unauthenticated
// POSTs.
//
// This guard reads every function source and allows only three shapes for a
// call to one of these gates:
//   1. `return requireAdmin(...)`               (passes the union through)
//   2. `const x = await requireAdmin(...)` where the same file later tests
//      `x instanceof Response`
//   3. `(await requireAdmin(...)) instanceof Response`
// Anything else fails. A `.catch(...)` on the call always fails, because the
// only reason to add one is to turn the result into a boolean.

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'

const GATES = ['requireAdmin', 'requireInternalOrAdmin', 'requireAnyRole'] as const
const ROOT = new URL('../', import.meta.url)

/**
 * Blank out comments and the contents of string and template literals, keeping
 * every newline and the offsets of all code. A regex stripper is not enough
 * here: `//[^\n]*` also deletes the rest of a line after `'https://'`, and
 * `/\*[\s\S]*?\*\/` deletes real code after a string such as `'image/*'`, and
 * either would let a misuse on that line or in that span go unseen.
 */
export function codeOnly(src: string): string {
  const out = src.split('')
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '
  }
  let i = 0
  let lastSig = ''
  while (i < src.length) {
    const c = src[i]
    const n = src[i + 1]
    if (c === '/' && n === '/') {
      const end = src.indexOf('\n', i)
      const stop = end === -1 ? src.length : end
      blank(i, stop)
      i = stop
      continue
    }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2)
      const stop = end === -1 ? src.length : end + 2
      blank(i, stop)
      i = stop
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') j++
        else if (c !== '`' && src[j] === '\n') break
        j++
      }
      blank(i + 1, j)
      i = j + 1
      lastSig = c
      continue
    }
    // A slash after an operator or opening bracket starts a regex literal.
    if (c === '/' && (lastSig === '' || '(,=:[!&|?{};+-*%<>~^'.includes(lastSig))) {
      let j = i + 1
      let inClass = false
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue }
        if (src[j] === '[') inClass = true
        else if (src[j] === ']') inClass = false
        else if (src[j] === '/' && !inClass) break
        j++
      }
      blank(i + 1, j)
      i = j + 1
      lastSig = '/'
      continue
    }
    if (!/\s/.test(c)) lastSig = c
    i++
  }
  return out.join('')
}

/** Escape every RegExp metacharacter, backslash included. */
const escapeRegExp = (v: string) => v.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')

/** Index just past the `)` that closes the `(` at `open`, or -1. */
function closeParen(s: string, open: number): number {
  let depth = 0
  for (let k = open; k < s.length; k++) {
    if (s[k] === '(') depth++
    else if (s[k] === ')' && --depth === 0) return k + 1
  }
  return -1
}

export type Finding = { line: number; gate: string; why: string }

/**
 * Report every call of a gate in `src` whose result is not handled by one of
 * the allowed shapes. Names in `skip` are gates this file defines itself with a
 * return type that is not a Response union; those calls are not checked.
 */
export function findBooleanReads(src: string, skip: ReadonlySet<string> = new Set()): { calls: number; findings: Finding[] } {
  const s = codeOnly(src)
  const findings: Finding[] = []
  let calls = 0
  const re = new RegExp(`\\b(${GATES.join('|')})\\s*\\(`, 'g')
  for (const m of s.matchAll(re)) {
    const gate = m[1]
    if (skip.has(gate)) continue
    const at = m.index!
    const before = s.slice(0, at)
    // Definitions and member access (`foo.requireAdmin(`) are not calls of the gate.
    if (/\bfunction\s*$/.test(before) || /\.\s*$/.test(before)) continue
    calls++
    const line = before.split('\n').length
    const end = closeParen(s, at + m[0].length - 1)
    const after = end === -1 ? '' : s.slice(end)
    const flag = (why: string) => findings.push({ line, gate, why })

    if (/^\s*\.\s*catch\s*\(/.test(after)) { flag('.catch() on the result turns a Response into a boolean'); continue }
    if (/\breturn\s+(await\s+)?$/.test(before)) continue
    if (/\(\s*await\s+$/.test(before) && /^\s*\)\s*instanceof\s+Response\b/.test(after)) continue
    // The value lands in a variable either directly (`x = await gate(...)`) or
    // as an arm of a ternary on the right of one (`x = c ? await gate(...) : ...`).
    let name: string | undefined
    const direct = before.match(/\b([A-Za-z_$][\w$]*)\s*=\s*(await\s+)?$/)
    if (direct && !/[=!<>]=\s*(await\s+)?$/.test(before)) name = direct[1]
    else if (/[?:]\s*(await\s+)?$/.test(before) && !/\?\.\s*$/.test(before)) {
      // The declaration must be the start of this same expression: no `;`
      // since it, and every later line up to the call continues the ternary.
      const decls = [...before.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=(?!=)/g)]
      const decl = decls.at(-1)
      if (decl) {
        const tail = before.slice(decl.index! + decl[0].length)
        const cont = tail.split('\n').slice(1)
        if (!tail.includes(';') && cont.length > 0 && cont.every(l => /^\s*[?:]/.test(l))) name = decl[1]
      }
    }
    if (name) {
      const rest = s.slice(end === -1 ? at : end)
      if (new RegExp(`\\b${escapeRegExp(name)}\\s+instanceof\\s+Response\\b`).test(rest)) continue
      flag(`result stored in \`${name}\` but never checked with \`${name} instanceof Response\``)
      continue
    }
    flag('result read as a boolean; assign it and check `instanceof Response`')
  }
  return { calls, findings }
}

async function* sources(dir: URL): AsyncGenerator<URL> {
  for await (const e of Deno.readDir(dir)) {
    const u = new URL(e.name + (e.isDirectory ? '/' : ''), dir)
    if (e.isDirectory) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      yield* sources(u)
    } else if (e.name.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(e.name)) {
      yield u
    }
  }
}

// A local definition only matters if it returns a Response on failure. The
// three feedback functions (reply-to-feedback, notify-feedback-status,
// forward-feedback-to-github) define their own requireAdmin returning
// `{ ... } | Response`, so the same rule applies to them and they are checked.
// A local gate with any other return type (a plain boolean, say) is skipped.
export function localNonResponseGates(src: string): Set<string> {
  const s = codeOnly(src)
  const skip = new Set<string>()
  for (const g of GATES) {
    const m = new RegExp(`\\bfunction\\s+${g}\\s*\\(`).exec(s)
    if (!m) continue
    const end = closeParen(s, m.index + m[0].length - 1)
    if (end === -1) continue
    // The return type runs from `):` to the `{` that opens the body. Object
    // types inside it (`Promise<{ userId: string } | Response>`) carry their
    // own braces, so the body brace is the first `{` at angle-bracket depth 0.
    const rest = s.slice(end)
    const colon = rest.match(/^\s*:/)
    if (!colon) continue // no annotation: cannot tell, so check it like the shared gate
    let angle = 0, brace = 0, k = colon[0].length
    for (; k < rest.length; k++) {
      const ch = rest[k]
      if (ch === '<') angle++
      else if (ch === '>' && rest[k - 1] !== '=') angle--
      else if (ch === '{') { if (angle === 0 && brace === 0) break; brace++ }
      else if (ch === '}') brace--
    }
    if (!/\bResponse\b/.test(rest.slice(colon[0].length, k))) skip.add(g)
  }
  return skip
}

Deno.test('classifier: allowed shapes pass, boolean reads fail', () => {
  const ok = [
    `const auth = await requireAdmin(req, db)\nif (auth instanceof Response) return auth`,
    `return requireAdmin(req, serviceClient)`,
    `if ((await requireAnyRole(req, db, ['admin'])) instanceof Response) return x`,
    `let a\na = await requireInternalOrAdmin(req, db)\nif (a instanceof Response) return a`,
    `async function requireAdmin(req: Request): Promise<X | Response> { return y }`,
    `// !await requireAdmin(req, db).catch(() => false)\nconst a = await requireAdmin(req, db)\nif (a instanceof Response) return a`,
    `const msg = "!await requireAdmin(req)"`,
    `const gate = req.method === 'POST'\n  ? await requireInternalOrAdmin(req, db)\n  : await requireAdmin(req, db)\nif (gate instanceof Response) return gate`,
    `if (x) return y\nconst _auth = config._deps?.authorize\n  ? await config._deps.authorize(req, s)\n  : await requireInternalOrAdmin(req, s)\nif (_auth instanceof Response) return _auth`,
  ]
  for (const src of ok) assertEquals(findBooleanReads(src).findings, [], src)

  const bad = [
    `if (!hasValidWebhookSecret(req, 'S') && !await requireAdmin(req, db).catch(() => false)) return e`,
    `const isAdmin = await requireAdmin(req, supabase).catch(() => false)`,
    `const isAdmin = await requireAdmin(req, supabase)\nif (!isAdmin) return e`,
    `if (await requireInternalOrAdmin(req, db)) go()`,
    `if (!(await requireAdmin(req, db))) return e`,
    `const ok = secret || await requireAnyRole(req, db, ['admin', 'editor'])`,
    `const ok = await requireAdmin(req, db) && other`,
    `const gate = post ? await requireInternalOrAdmin(req, db) : null\nif (!gate) return e`,
    `if (post ? await requireAdmin(req, db) : true) go()`,
    // A string ending in a comment opener must not hide the code after it.
    `const t = 'image/*'\nif (await requireAdmin(req, db)) go()\n/* x */`,
    `const u = 'https://x'; if (!await requireAdmin(req, db)) return e`,
  ]
  for (const src of bad) assertEquals(findBooleanReads(src).findings.length, 1, src)
})

Deno.test('local gate definitions: Response unions are checked, others skipped', () => {
  const union = `async function requireAdmin(\n  req: Request,\n  svc: SupabaseClient,\n): Promise<{ userId: string; displayName: string } | Response> {\n  return x\n}`
  assertEquals([...localNonResponseGates(union)], [])
  assertEquals([...localNonResponseGates(`function requireAdmin(req: Request): Promise<Response | { a: 1 }> { }`)], [])
  assertEquals([...localNonResponseGates(`async function requireAdmin(req: Request): Promise<boolean> { return true }`)], ['requireAdmin'])
  assertEquals([...localNonResponseGates(`function requireAnyRole(req: Request): { ok: boolean } { return { ok: true } }`)], ['requireAnyRole'])
  // And the union case is actually enforced end to end.
  const misuse = union + `\nconst r = await requireAdmin(req, svc)\nif (!r) return e`
  assertEquals(findBooleanReads(misuse, localNonResponseGates(misuse)).findings.length, 1)
})

Deno.test('no edge function reads an auth gate result as a boolean', async () => {
  let files = 0
  let calls = 0
  const problems: string[] = []
  for await (const u of sources(ROOT)) {
    const rel = u.pathname.slice(ROOT.pathname.length)
    const src = await Deno.readTextFile(u)
    if (!GATES.some(g => src.includes(g))) continue
    files++
    const r = findBooleanReads(src, localNonResponseGates(src))
    calls += r.calls
    for (const f of r.findings) problems.push(`${rel}:${f.line} ${f.gate}: ${f.why}`)
  }
  // Positive control: a scan that matched nothing would also report no problems.
  assert(files >= 150, `only ${files} files reference an auth gate; the scan is not seeing the tree`)
  assert(calls >= 180, `only ${calls} gate calls found; the scan is not seeing the tree`)
  assertEquals(problems, [], `auth gate results read as booleans:\n${problems.join('\n')}`)
})
