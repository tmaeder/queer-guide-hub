import {
  normalizeSourceContext,
  type ProductSourceContext,
  SOURCE_CONTEXT_GUIDANCE,
} from './marketplace-source-context.ts'
import { MARKETPLACE_RELEVANCE_POLICY } from './marketplace-relevance-policy.ts'

export const CF_RELEVANCE_DEFAULT_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast'

export interface RelevanceResult {
  relevance_score: number
  queer_relevant: boolean
  confidence: number
  reasoning: string
  suggested_tags: string[]
  sensitivity_flags: {
    category: 'legal' | 'medical' | 'nsfw'
    confidence: number
    severity: 'low' | 'medium' | 'high'
    indicators: string[]
  }[]
}

export const STAGING_RELEVANCE_SYSTEM = `Assess marketplace audience fit and sensitivity.
${MARKETPLACE_RELEVANCE_POLICY}
${SOURCE_CONTEXT_GUIDANCE}
Return relevance_score (audience fit, 0-1) separately from confidence (certainty, 0-1).
queer_relevant is true when relevance_score >= 0.5.
Also flag sensitivity: nsfw (explicit adult), medical (health claims), legal (legal claims).
Return ONLY JSON, no markdown.`

// Coerce CF Workers AI result (.result.response can be a string OR an object).
function coerceText(x: unknown): string {
  if (typeof x === 'string') return x
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    return String(o.response ?? o.text ?? JSON.stringify(o))
  }
  return String(x ?? '')
}

export interface RelevanceInput {
  title: string
  description: string
  brand?: string
  category?: string
  tags?: string[]
  source_context?: ProductSourceContext[]
}

export function buildStagingRelevanceRequest(item: RelevanceInput) {
  const userPrompt = `Product: ${item.title}\nBrand: ${item.brand || 'N/A'}\nCategory: ${
    item.category || 'N/A'
  }\nTags: ${(item.tags || []).join(', ')}\nDescription: ${
    item.description.slice(0, 800)
  }\nSource context: ${
    JSON.stringify(normalizeSourceContext(item.source_context))
  }\n\nReturn ONLY minified JSON: {"queer_relevant":boolean,"relevance_score":0-1,"confidence":0-1,"reasoning":"brief","suggested_tags":[],"sensitivity_flags":[]}. Each sensitivity flag has category (legal|medical|nsfw), confidence (0-1), severity (low|medium|high), indicators (string[]).`
  return {
    messages: [{ role: 'system', content: STAGING_RELEVANCE_SYSTEM }, {
      role: 'user',
      content: userPrompt,
    }],
    max_tokens: 512,
  }
}

export async function validateMarketplaceRelevance(
  item: RelevanceInput,
  fetcher: typeof fetch = fetch,
): Promise<RelevanceResult> {
  // Cloudflare Workers AI (primary). ANTHROPIC_API_KEY is not configured project-wide,
  // and CF is the chosen provider. Native /ai/run endpoint (the /ai/v1 compat endpoint
  // hangs on JSON mode); coerce the string|object response before parsing.
  const acct = Deno.env.get('CF_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID')
  const cfToken = Deno.env.get('CF_AI_API_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN')
  if (!acct || !cfToken) {
    throw new Error('CF Workers AI not configured (CF_ACCOUNT_ID + CF_AI_API_TOKEN)')
  }
  // Relevance is a classification task → the cheap 8B is ample and ~9x cheaper
  // per token than the 70B this used to default to (cost control, invoice IN-72568830).
  const model = Deno.env.get('CF_AI_MODEL') || CF_RELEVANCE_DEFAULT_MODEL

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 45000)
  let data: unknown
  try {
    const res = await fetcher(
      `https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/${model}`,
      {
        method: 'POST',
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${cfToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(buildStagingRelevanceRequest(item)),
      },
    )
    if (!res.ok) throw new Error(`workers-ai ${res.status}: ${(await res.text()).slice(0, 150)}`)
    data = await res.json()
  } finally {
    clearTimeout(timer)
  }
  return parseMarketplaceRelevanceResult(data)
}

export function parseMarketplaceRelevanceResult(data: unknown): RelevanceResult {
  const text = coerceText(
    (data as { result?: { response?: unknown } })?.result?.response ??
      (data as { result?: unknown })?.result,
  )
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) throw new Error('non-json LLM response')
  const parsed = JSON.parse(match[0])
  if (
    typeof parsed.relevance_score !== 'number' || !Number.isFinite(parsed.relevance_score) ||
    parsed.relevance_score < 0 || parsed.relevance_score > 1 ||
    typeof parsed.confidence !== 'number' || !Number.isFinite(parsed.confidence) ||
    parsed.confidence < 0 || parsed.confidence > 1
  ) {
    throw new Error('invalid relevance score or confidence')
  }
  return {
    relevance_score: parsed.relevance_score,
    queer_relevant: parsed.relevance_score >= 0.5,
    confidence: parsed.confidence,
    reasoning: String(parsed.reasoning || ''),
    suggested_tags: Array.isArray(parsed.suggested_tags) ? parsed.suggested_tags.slice(0, 10) : [],
    sensitivity_flags: Array.isArray(parsed.sensitivity_flags)
      ? parsed.sensitivity_flags.filter((f: Record<string, unknown>) =>
        ['legal', 'medical', 'nsfw'].includes(f.category as string)
      ).slice(0, 5)
      : [],
  }
}
