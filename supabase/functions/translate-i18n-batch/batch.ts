/**
 * Batch translation that cannot be stalled by one string.
 *
 * Until 2026-12-12 the prompt asked for `{ "<source string>": "<translation>" }`,
 * so the model had to echo every English source back as a JSON key. A source
 * carrying an unbalanced quote (`XXL Dildo "The Javelin Black`) or a stray
 * brace then came back as invalid JSON. The whole batch failed with
 * "LLM returned non-JSON output", nothing was written, and the next run
 * selected the same oldest rows again. Measured on prod: marketplace title
 * targets for ar, de, ja, ko and ru each sat at 173 to 275 consecutive
 * failures, with no successful run since 2026-11-29 to 2026-12-04.
 *
 * Two changes:
 *  - Sources are sent as `{ "1": "...", "2": "..." }` and the answer is read
 *    by number. A source never has to survive as a JSON key, and a model that
 *    "tidies" a key's punctuation no longer loses the translation.
 *  - When the answer cannot be parsed, the batch is split in half and each
 *    half is retried. A string that still fails on its own is reported as
 *    untranslatable, so the caller can record it and move on. Splitting stops
 *    at the deadline, leaving the rest for the next run unmarked.
 *
 * A thrown call (timeout, provider error) is not split: it says nothing about
 * the strings, so the batch fails as before and nothing is recorded.
 */

export type CallModel = (userMessage: string) => Promise<string>

export interface TranslateResult {
  /** Translation per input index. Missing index = no translation this run. */
  translations: Map<number, string>
  /** Indexes that failed alone with an unparseable answer. */
  untranslatable: number[]
  /** Set when the model call itself threw. */
  error: string | null
  /** Model calls made, including splits. */
  calls: number
  /** Indexes left untried because the deadline passed. */
  deferred: number[]
}

export function buildUserMessage(locale: string, noun: string, sources: string[]): string {
  const numbered: Record<string, string> = {}
  sources.forEach((s, i) => {
    numbered[String(i + 1)] = s
  })
  return (
    `Locale target: ${locale}\n\n` +
    `Translate each of the following ${noun}. The input is a JSON object mapping a number to an English string. ` +
    `Answer with a JSON object that maps the same numbers to the translations.\n\n` +
    JSON.stringify(numbered)
  )
}

/**
 * Read a numbered answer. Returns null when the text holds no parsable JSON
 * object; otherwise a translation (or null) per input position.
 */
export function parseNumbered(text: string, count: number): Array<string | null> | null {
  const json = extractJson(text)
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null
  const obj = json as Record<string, unknown>
  const out: Array<string | null> = []
  for (let i = 0; i < count; i++) {
    const v = obj[String(i + 1)]
    out.push(typeof v === 'string' && v.trim() !== '' ? v : null)
  }
  return out
}

export async function translateIsolating(
  sources: string[],
  buildMessage: (subset: string[]) => string,
  call: CallModel,
  opts: { deadline: number; now?: () => number },
): Promise<TranslateResult> {
  const now = opts.now ?? Date.now
  const result: TranslateResult = {
    translations: new Map(),
    untranslatable: [],
    error: null,
    calls: 0,
    deferred: [],
  }

  async function run(indexes: number[]): Promise<void> {
    if (indexes.length === 0 || result.error) return
    if (result.calls > 0 && now() >= opts.deadline) {
      result.deferred.push(...indexes)
      return
    }
    result.calls++
    let text: string
    try {
      text = await call(buildMessage(indexes.map((i) => sources[i])))
    } catch (e) {
      result.error = e instanceof Error ? e.message : 'LLM error'
      return
    }
    const parsed = parseNumbered(text, indexes.length)
    if (parsed) {
      parsed.forEach((t, k) => {
        if (t !== null) result.translations.set(indexes[k], t)
      })
      return
    }
    if (indexes.length === 1) {
      result.untranslatable.push(indexes[0])
      return
    }
    const mid = Math.ceil(indexes.length / 2)
    await run(indexes.slice(0, mid))
    await run(indexes.slice(mid))
  }

  await run(sources.map((_, i) => i))
  return result
}

/**
 * Extract a JSON object from model text. Tolerates surrounding prose and code
 * fences. Braces inside JSON strings are skipped, so a `}` in a translation
 * does not end the object early.
 */
export function extractJson(text: string): unknown | null {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    // fall through
  }
  let start = text.indexOf('{')
  while (start >= 0) {
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < text.length; i++) {
      const c = text[i]
      if (inString) {
        if (escaped) escaped = false
        else if (c === '\\') escaped = true
        else if (c === '"') inString = false
        continue
      }
      if (c === '"') inString = true
      else if (c === '{') depth++
      else if (c === '}') {
        depth--
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1))
          } catch {
            break
          }
        }
      }
    }
    start = text.indexOf('{', start + 1)
  }
  return null
}
