// Attaches source evidence to people waiting in the admin "personality-publication"
// queue, so a case arrives with a quote and a link per field and the admin only
// has to approve.
//
// It never verifies anything. The claim guard forbids service_role from writing
// a `verified` claim, by design: a person's LGBTQ+ connection is published only
// after a human reads the evidence. This function writes PENDING claims, each
// carrying the exact current field value and a source URL, and records the
// verbatim quotes in enrichment_status.personality_source_verify. Approving the
// case (api_private.freigabe_personality) promotes those claims under the
// admin's own JWT.
//
// What counts as grounded is decided in code, not by the model
// (_shared/personality-grounding.ts): every quote must be a verbatim substring of
// the text we fetched, and the community fields need an explicit LGBTQ+ term.
// The model's confidence is never read. A field is drafted only when it is
// empty or fails the publication shape rules, and only from the fetched text.
// If any required field cannot be grounded, nothing is written and the case
// stays blocked as `unsupported`.
//
// Identity: a Wikipedia article counts only when its Wikidata item is the
// person's own QID; any other page must name the person and, when we know it,
// their birth year.
//
// Auth: x-internal-secret (cron) or an admin. Body: { batch_size?, dry_run?, ids? }

import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { decodeBytes } from '../_shared/decode-charset.ts'
import { discoverCanonicalWikipedia } from '../_shared/personality-canonical-wikipedia.ts'
import { chatCompletion } from './bounded-openai-client.ts'
import {
  CONNECTION_BASIS,
  CONNECTIONS,
  type Connection,
  fieldShapeOk,
  groundingVerdict,
  htmlToText,
  pageNamesPerson,
  usableSourceUrl,
} from '../_shared/personality-grounding.ts'

import { applyOnce } from './confirmed-apply.ts'
import { InvocationDeferred, requireBudget, withInvocationDeadline } from './strict-invocation-deadline.ts'
import { boundSourceFetch } from './source-fetch.ts'

const CALLER = 'personality-source-verify'
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const STRONG_MODEL = 'gpt-4.1'
const UA = 'QueerGuideBot/1.0 (https://queer.guide; personality-source-verify)'
const ALL_FIELDS = ['description', 'lgbti_details', 'lgbti_connection', 'bio', 'profession', 'pronouns'] as const
const DRAFTABLE = ['description', 'lgbti_details', 'lgbti_connection'] as const
const MAX_SOURCES = 3
const MAX_TEXT = 14000
const WORK_BUDGET_MS = 125_000
const FINISH_BUDGET_MS = 135_000
const APPLY_RESERVE_MS = 10_000

type Fields = Record<string, string | null>
interface SourceRow {
  id: string; slug: string; entity_id: string | null; url: string | null
  identity_match: string | null; decision: string | null; connection_basis: string | null
}
interface Candidate {
  id: string; name: string; wikidata_qid: string | null; birth_date: string | null
  fields: Fields; verified: string[]; fingerprint: string; sources: SourceRow[]
}
interface Fetched {
  source_id: string | null; url: string; title: string; text: string
  confidence: number; connection_basis: string | null
  evidenceSegments?: string[]
}

type JsonObj = { [key: string]: unknown }
const obj = (v: unknown): JsonObj => (v && typeof v === 'object' ? (v as JsonObj) : {})

async function fetchJson(url: string, fetcher: typeof fetch): Promise<JsonObj> {
  const res = await fetcher(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json()
}

async function wikipedia(url: string, fetcher: typeof fetch): Promise<{ title: string; text: string; qid: string | null } | null> {
  const m = url.match(/^https:\/\/en\.wikipedia\.org\/wiki\/([^?#]+)/)
  if (!m) return null
  const title = decodeURIComponent(m[1])
  const api = 'https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=extracts|pageprops' +
    `&explaintext=1&ppprop=wikibase_item&titles=${encodeURIComponent(title)}`
  const j = await fetchJson(api, fetcher)
  const page = obj(Object.values(obj(obj(j.query).pages))[0])
  if (!page.extract) return null
  const qid = obj(page.pageprops).wikibase_item
  return {
    title: typeof page.title === 'string' ? page.title : title,
    text: String(page.extract).slice(0, MAX_TEXT),
    qid: typeof qid === 'string' ? qid : null,
  }
}

async function webPage(url: string, fetcher: typeof fetch): Promise<{ title: string; text: string } | null> {
  const res = await fetcher(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(10000) })
  if (!res.ok || !/html|text/i.test(res.headers.get('content-type') ?? '')) return null
  const bytes = new Uint8Array(await res.arrayBuffer()).slice(0, 1_000_000)
  const { title, text } = htmlToText(decodeBytes(bytes, res.headers.get('content-type'), { truncated: true }).text)
  return text.length < 200 ? null : { title, text: text.slice(0, MAX_TEXT) }
}

/** Fetch usable sources whose identity matches this exact person. */
async function gatherSources(c: Candidate, signal: AbortSignal): Promise<Fetched[]> {
  const fetcher = boundSourceFetch(signal)
  const rows = c.sources.filter((s) =>
    usableSourceUrl(s.url) && s.decision !== 'hold' && (s.identity_match ?? 'exact') === 'exact'
  )
  const out: Fetched[] = []
  for (const s of rows.filter((r) => r.slug !== 'wikidata')) {
    signal.throwIfAborted()
    if (out.length >= MAX_SOURCES) break
    const url = s.url!
    try {
      if (/^https:\/\/en\.wikipedia\.org\/wiki\//.test(url)) {
        const w = await wikipedia(url, fetcher)
        if (!w || !c.wikidata_qid || w.qid !== c.wikidata_qid) continue
        out.push({ source_id: s.id || null, url, title: w.title, text: w.text, confidence: 0.9, connection_basis: s.connection_basis })
      } else if (!/wikipedia\.org|wikidata\.org/.test(url)) {
        const p = await webPage(url, fetcher)
        if (!p || !pageNamesPerson(p.text, c.name, c.birth_date)) continue
        out.push({ source_id: s.id, url, title: p.title || new URL(url).hostname, text: p.text, confidence: 0.8, connection_basis: s.connection_basis })
      }
    } catch {
      signal.throwIfAborted()
      // Unreachable source within its ordinary budget: try the next one.
    }
  }
  // A private manual intake may carry an exact QID without a source row.
  // Discover only its canonical English article, retaining a null source ID for
  // the existing guarded SQL apply. Do not replace an explicitly held source.
  if (out.length < MAX_SOURCES) {
    signal.throwIfAborted()
    const w = await discoverCanonicalWikipedia(c, fetcher)
    signal.throwIfAborted()
    if (w && !out.some((source) => source.url === w.url) &&
        !c.sources.some((source) => source.url === w.url)) {
      out.push({ source_id: null, url: w.url, title: w.title, text: w.text, evidenceSegments: w.evidenceSegments, confidence: 0.9, connection_basis: null })
    }
  }
  return out
}

const SYS = `You check a profile of a real person against source texts. Output ONLY one JSON object.
Rules:
- Use ONLY the numbered SOURCE texts. No outside knowledge.
- Quotes must be copied character-for-character from one source; never paraphrase. If a source has omitted article text, never quote across that omission.
- NEVER infer sexual orientation or gender identity. lgbti_details and lgbti_connection need a quote that
  explicitly states the LGBTQ+ connection (e.g. the person is described as gay/lesbian/trans/queer, does LGBTQ+
  activism, is an ally of LGBTQ+ people, or performs in explicitly LGBTQ+ work). If no such quote exists, return null.
- Drafts are English, direct and factual, no praise words, no "explore/discover/vibrant".
  description: 120-240 characters. lgbti_details: at least 80 characters, explains the LGBTQ+ connection.
  lgbti_connection: one of community_member (self-identified or publicly identified LGBTQ+),
  activist (LGBTQ+ activism), ally (support for LGBTQ+ people), representation (explicitly LGBTQ+ cultural work).
Schema: {"drafts":{"description"?:string,"lgbti_details"?:string,"lgbti_connection"?:string},
 "evidence":{"<field>":{"source":<number>,"quotes":[string, ...]}|null}}
Give evidence for every field listed under GROUND, for the value shown or for your draft. Up to 4 quotes per field.`

function parseJson(text: unknown): JsonObj | null {
  if (text && typeof text === 'object') return text as JsonObj
  const m = String(text ?? '').match(/\{[\s\S]*\}/)
  try { return m ? JSON.parse(m[0]) : null } catch { return null }
}

type Outcome = { state: string; detail: unknown; drafts?: Fields; claims?: unknown[] }

async function verifyOne(supabase: ReturnType<typeof getServiceClient>, c: Candidate, workDeadline: number): Promise<Outcome> {
  requireBudget(workDeadline)
  const required = ALL_FIELDS.filter((f) =>
    (DRAFTABLE as readonly string[]).includes(f) || (c.fields[f] ?? '').trim() !== ''
  )
  const toDraft = DRAFTABLE.filter((f) => !fieldShapeOk(f, c.fields[f]))
  const toGround = required.filter((f) => toDraft.includes(f as never) || !c.verified.includes(f))
  if (toGround.length === 0) return { state: 'already_verified', detail: null }

  const sources = await withInvocationDeadline(workDeadline, WORK_BUDGET_MS, (signal) => gatherSources(c, signal))
  if (!sources.length) return { state: 'no_source', detail: 'no reachable source with a matching identity' }

  const current = toGround.map((f) =>
    `${f}: ${toDraft.includes(f as never) ? '(DRAFT this from the sources)' : JSON.stringify(c.fields[f])}`
  ).join('\n')
  const user = `PERSON: ${c.name}\nGROUND:\n${current}\n\n` +
    sources.map((s, i) => `SOURCE ${i + 1} (${s.url}):\n${s.text}`).join('\n\n')
  // Two attempts: the second tells the model what was wrong with the first
  // (unparseable reply, or a draft outside the length rules). Grounding is still
  // checked in code below, so a retry can never weaken it.
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: SYS }, { role: 'user', content: user },
  ]
  let j: JsonObj | null = null
  let drafts: Fields = {}
  let problem = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    requireBudget(workDeadline)
    const base = { callerFn: CALLER, contextKey: c.id, temperature: 0, max_tokens: 1500, messages, strictDeadlineAt: workDeadline }
    // Llama 70B failed 11 of 22 drafts on length or JSON; OpenAI drafts, Llama is the fallback.
    const res = await chatCompletion(supabase, {
      ...base, backend: 'openai', model: STRONG_MODEL, response_format: { type: 'json_object' },
    }).catch((e) => {
      if (e instanceof InvocationDeferred) throw e
      requireBudget(workDeadline)
      console.warn(`[${CALLER}] OpenAI draft failed, falling back: ${(e as Error).message}`)
      return chatCompletion(supabase, { ...base, model: MODEL })
    })
    requireBudget(workDeadline)
    j = parseJson(res?.content)
    problem = ''
    drafts = {}
    if (!j) problem = 'Your reply was not a single JSON object. Reply with the JSON object only.'
    else {
      for (const f of toDraft) {
        const d = obj(j.drafts)[f]
        const v = typeof d === 'string' ? d.trim() : ''
        if (!fieldShapeOk(f, v)) {
          problem = `drafts.${f} is invalid (${v.length} characters). ` +
            (f === 'description' ? 'It must be 120-240 characters.'
              : f === 'lgbti_details' ? 'It must be at least 80 characters.'
              : 'It must be one of community_member, activist, ally, representation.') +
            ' Return the full JSON again with that fixed.'
          break
        }
        drafts[f] = v
      }
    }
    if (!problem) break
    messages.push({ role: 'assistant', content: String(res?.content ?? '') }, { role: 'user', content: problem })
  }
  if (!j) return { state: 'unsupported', detail: 'model returned no JSON' }
  if (problem) return { state: 'unsupported', detail: problem }

  const failures: Record<string, string> = {}
  const claims: unknown[] = []
  for (const f of toGround) {
    const value = drafts[f] ?? c.fields[f]
    const ev = obj(obj(j.evidence)[f])
    const src = sources[Number(ev.source) - 1]
    if (!src) { failures[f] = 'no_source_cited'; continue }
    const v = groundingVerdict(f, ev.quotes, src.evidenceSegments ?? src.text)
    if (!v.ok) { failures[f] = v.reason; continue }
    let basis: string | null = null
    if (f === 'lgbti_connection') {
      basis = CONNECTION_BASIS[value as Connection]
      if (!(CONNECTIONS as readonly string[]).includes(value ?? '') ||
          (src.connection_basis && src.connection_basis !== basis)) { failures[f] = 'connection_basis_conflict'; continue }
    }
    claims.push({
      field: f, value, source_id: src.source_id, source_url: src.url, source_title: src.title,
      quotes: ev.quotes, confidence: src.confidence, connection_basis: basis,
    })
  }
  if (Object.keys(failures).length) return { state: 'unsupported', detail: failures }
  return { state: 'grounded', detail: null, drafts, claims }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const startedAt = Date.now()
  const workDeadline = startedAt + WORK_BUDGET_MS
  const finishDeadline = startedAt + FINISH_BUDGET_MS
  const supabase = getServiceClient()
  const auth = await requireInternalOrAdmin(req, supabase)
  if (auth instanceof Response) return auth

  const body = await req.json().catch(() => ({}))
  const batch = Math.max(1, Math.min(20, Number(body.batch_size) || 5))
  const dryRun = body.dry_run === true
  // Authentication remains the existing gate. If there is no budget left to
  // fetch the snapshot, do not pretend to know how many candidates remain.
  let candidateTimeout: number
  try { candidateTimeout = requireBudget(workDeadline) }
  catch { return errorResponse('candidate read deferred before selection', 503, req) }
  const { data, error } = await supabase.rpc('personality_source_verify_candidates', { p_limit: batch })
    .abortSignal(AbortSignal.timeout(candidateTimeout))
  if (error) return errorResponse(`candidates: ${error.message}`, 500, req)

  const ids: string[] | null = Array.isArray(body.ids) ? body.ids : null
  const candidates = ((data ?? []) as Candidate[]).filter((c) => !ids || ids.includes(c.id))
  const results: unknown[] = []
  const tally: Record<string, number> = {}
  let llmFailures = 0
  let changed = 0
  let deferred = 0
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]
    let out: Outcome
    try { requireBudget(workDeadline) }
    catch { deferred = candidates.length - i; break }
    try {
      out = await verifyOne(supabase, c, workDeadline)
      llmFailures = 0
    } catch (e) {
      if (e instanceof InvocationDeferred || Date.now() >= workDeadline) {
        deferred = candidates.length - i
        tally.deferred = (tally.deferred ?? 0) + 1
        results.push({ id: c.id, name: c.name, state: 'deferred', detail: 'invocation budget exhausted' })
        break
      }
      // Provider outage is not evidence about the person: record nothing.
      results.push({ id: c.id, name: c.name, state: 'error', detail: String((e as Error).message ?? e) })
      tally.error = (tally.error ?? 0) + 1
      if (++llmFailures >= 3) break
      continue
    }
    if (!dryRun) {
      let applyTimeout: number
      try {
        requireBudget(finishDeadline, APPLY_RESERVE_MS)
        applyTimeout = requireBudget(finishDeadline)
      } catch {
        deferred = candidates.length - i
        tally.deferred = (tally.deferred ?? 0) + 1
        results.push({ id: c.id, name: c.name, state: 'deferred', detail: 'apply not dispatched' })
        break
      }
      const disposition = await applyOnce(out.state, () =>
        supabase.rpc('personality_source_verify_apply', {
          p_id: c.id, p_result: { ...out, fingerprint: c.fingerprint },
        }).abortSignal(AbortSignal.timeout(applyTimeout))
      )
      if (disposition === 'applied') changed++
      else {
        out = {
          state: disposition === 'refused' ? 'apply_refused' : 'apply_unknown',
          detail: disposition === 'refused' ? 'guarded apply refused' : 'guarded apply outcome unknown',
        }
      }
    }
    tally[out.state] = (tally[out.state] ?? 0) + 1
    results.push({ id: c.id, name: c.name, ...out })
  }
  return jsonResponse({ success: true, dry_run: dryRun, processed: results.length, examined: results.length, changed, tally, results,
    ...(deferred > 0 ? { partial: true, reason: 'verifier_deadline_deferred', deferred } : {}),
  }, 200, req)
})
