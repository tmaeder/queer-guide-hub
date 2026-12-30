import { parseExpressionAt, tokenizer } from 'npm:acorn@8.18.0'

type Ast = { type: string; [key: string]: unknown }
export type SourceRecord = Record<string, unknown>
export const SOURCE_ORIGIN = 'https://www.lavenderatlas.com'
const MAX_BYTES = 8_000_000

function ast(value: unknown): Ast {
  if (!value || typeof value !== 'object' || typeof (value as Ast).type !== 'string') throw new Error('Invalid literal AST')
  return value as Ast
}

/** Interpret data literals, never eval upstream JavaScript or call its functions. */
export function pageData(html: string): SourceRecord[] {
  if (html.length > MAX_BYTES) throw new Error('Lavender Atlas page exceeds size limit')
  const offset = html.lastIndexOf('data: [')
  if (offset < 0) throw new Error('Lavender Atlas page data missing (layout or upstream error)')
  let budget = 250_000
  function literal(value: unknown, env = new Map<string, unknown>(), depth = 0): unknown {
    if (--budget < 0 || depth > 80) throw new Error('Lavender Atlas literal exceeds complexity limit')
    const n = ast(value)
    const read = (v: unknown, scope = env) => literal(v, scope, depth + 1)
    switch (n.type) {
      case 'Literal':
        if (n.value === null || ['string', 'number', 'boolean'].includes(typeof n.value)) return n.value
        throw new Error('Unsupported literal value')
      case 'Identifier':
        if (env.has(String(n.name))) return env.get(String(n.name))
        if (n.name === 'undefined') return null
        break
      case 'ArrayExpression': return (n.elements as unknown[]).map(v => v === null ? null : read(v))
      case 'ObjectExpression': return Object.fromEntries((n.properties as unknown[]).map(value => {
        const p = ast(value)
        if (p.type !== 'Property' || p.computed || p.method || p.kind !== 'init') throw new Error('Non-literal object property')
        const k = ast(p.key)
        const key = String(k.name ?? k.value)
        if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Unsafe object key')
        return [key, read(p.value)]
      }))
      case 'UnaryExpression':
        if (n.operator === '-') {
          const v = read(n.argument)
          if (typeof v === 'number' && Number.isFinite(v)) return -v
        }
        break
      case 'SequenceExpression': {
        // All expressions must be literal, even though only the final value is returned.
        const values = (n.expressions as unknown[]).map(v => read(v))
        return values.at(-1)
      }
      case 'CallExpression': {
        const fn = ast(n.callee)
        if (fn.type !== 'FunctionExpression' || fn.async || fn.generator) break
        const statements = ast(fn.body).body as unknown[]
        if (statements.length !== 1 || ast(statements[0]).type !== 'ReturnStatement') break
        const params = fn.params as unknown[]
        const args = n.arguments as unknown[]
        if (params.length !== args.length) throw new Error('Literal parameter mismatch')
        const scope = new Map(env)
        params.forEach((p, i) => {
          if (ast(p).type !== 'Identifier') throw new Error('Non-literal parameter')
          scope.set(String(ast(p).name), read(args[i]))
        })
        return read(ast(statements[0]).argument, scope)
      }
    }
    throw new Error(`Executable or unsupported page data: ${n.type} ${n.name ?? ''}`)
  }
  // Svelte follows data with ", form: ...". Isolate the array before parsing
  // an expression, otherwise JavaScript interprets that comma as a sequence.
  const source = html.slice(offset + 6)
  const tokens = tokenizer(source, { ecmaVersion: 'latest' })
  let brackets = 0
  let end: number
  for (;;) {
    const token = tokens.getToken()
    if (token.type.label === 'eof') throw new Error('Unterminated page data')
    if (token.type.label === '[') brackets++
    if (token.type.label === ']' && --brackets === 0) { end = token.end; break }
  }
  const decoded = literal(parseExpressionAt(source.slice(0, end), 0, { ecmaVersion: 'latest' }))
  // Bound expanded data too: shared literal parameters can otherwise expand exponentially.
  let expanded = 0, chars = 0
  const stack = [decoded]
  while (stack.length) {
    const value = stack.pop()
    if (++expanded > 250_000) throw new Error('Expanded page data exceeds complexity limit')
    if (typeof value === 'string') chars += value.length
    else if (value && typeof value === 'object') stack.push(...Object.values(value))
    if (chars > MAX_BYTES) throw new Error('Expanded page data exceeds size limit')
  }
  if (!Array.isArray(decoded)) throw new Error('Expected page data array')
  return decoded.map(x => (x as { data?: SourceRecord } | null)?.data ?? {})
}

export function citySlugs(html: string): string[] {
  const cities = pageData(html).find(d => Array.isArray(d.cities))?.cities as SourceRecord[] | undefined
  if (!cities?.length) throw new Error('Lavender Atlas city index is empty')
  const slugs = cities.filter(c => c.status === 'active').map(c => String(c.slug))
  if (!slugs.length || slugs.some(s => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))) throw new Error('Invalid active city slugs')
  return [...new Set(slugs)].sort()
}

export function cityRecords(html: string, expectedSlug: string, url: string): SourceRecord[] {
  const data = pageData(html)
  const city = data.find(d => d.city)?.city as SourceRecord | undefined
  const directory = data.find(d => Array.isArray(d.listings))
  if (!city || city.slug !== expectedSlug || !directory) throw new Error('Unexpected or missing city directory')
  const listings = directory.listings as SourceRecord[]
  const events = directory.events === undefined ? [] : directory.events
  if (!Array.isArray(events)) throw new Error('Malformed city events')
  return [...listings.map(r => ({ ...r, _kind: 'listing' })), ...events.map(r => ({ ...r, _kind: 'event' }))]
    .map(r => ({ ...r, _city: city, _source: url }))
}

export async function getPage(url: string, fetcher: typeof fetch = fetch, getEnv: (name: string) => string | undefined = name => Deno.env.get(name)): Promise<string> {
  const parsed = new URL(url)
  if (parsed.origin !== SOURCE_ORIGIN || !/^\/(?:[a-z0-9-]+(?:\/events)?)?$/.test(parsed.pathname) || parsed.search) throw new Error('Unexpected Lavender Atlas URL')
  const response = await fetcher(url, {
    headers: { 'User-Agent': 'QueerGuideBot/1.0 (+https://queer.guide)', Accept: 'text/html' },
    signal: AbortSignal.timeout(25_000), redirect: 'error',
  })
  if (!response.ok) {
    await response.body?.cancel()
    if (![403, 429, 502, 503].includes(response.status)) throw new Error(`Lavender Atlas HTTP ${response.status} for ${parsed.pathname}`)
    const base = getEnv('EXTRACT_WORKER_URL')
    const secret = getEnv('EXTRACT_WORKER_SECRET') ?? getEnv('INTERNAL_INVOKE_SECRET')
    if (!base || !secret) throw new Error(`Lavender Atlas HTTP ${response.status}; internal extraction unavailable`)
    const worker = new URL(base)
    if (worker.protocol !== 'https:' || worker.hostname !== 'extract.queer.guide' || worker.username || worker.password || worker.port) throw new Error('Invalid internal source extractor')
    const extracted = await fetcher(new URL('/extract', worker), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25000),
      headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': secret },
      body: JSON.stringify({ url, raw: true, render: false, allowedHosts: [parsed.hostname] }),
    })
    if (!extracted.ok) { await extracted.body?.cancel(); throw new Error(`Lavender Atlas internal extraction HTTP ${extracted.status}`) }
    const receipt = JSON.parse(await readPage(extracted))
    if (receipt.finalUrl !== url || typeof receipt.rawHtml !== 'string' || receipt.rawHtml.length > MAX_BYTES) throw new Error('Invalid Lavender Atlas extraction receipt')
    return receipt.rawHtml
  }
  if (!response.headers.get('content-type')?.includes('text/html')) throw new Error('Lavender Atlas response is not HTML')
  return readPage(response)
}

async function readPage(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Empty Lavender Atlas response')
  const decoder = new TextDecoder()
  let html = '', bytes = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_BYTES) throw new Error('Lavender Atlas response exceeds size limit')
      html += decoder.decode(value, { stream: true })
    }
    return html + decoder.decode()
  } finally { await reader.cancel().catch(() => {}) }
}
