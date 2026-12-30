import {
  CATEGORY_CRITERIA,
  CATEGORY_EVIDENCE_POLICY,
  SHIPPING_FEE_CRITERIA,
  SHIPPING_FEE_QUESTION,
} from './marketplace-category-policy.ts'
import { SOURCE_CONTEXT_GUIDANCE } from './marketplace-source-context.ts'
export const CF_TAXONOMY_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast'

export const GROUP_DEPARTMENT: Record<string, string> = {
  anal_toys: 'intimacy',
  dildos: 'intimacy',
  masturbators: 'intimacy',
  vibrators: 'intimacy',
  cock_rings: 'intimacy',
  chastity: 'intimacy',
  pumps: 'intimacy',
  lubes: 'intimacy',
  poppers: 'intimacy',
  safer_sex: 'intimacy',
  sex_toys: 'intimacy',
  pup_play: 'bdsm_fetish',
  bondage: 'bdsm_fetish',
  impact_play: 'bdsm_fetish',
  gags: 'bdsm_fetish',
  hoods_masks: 'bdsm_fetish',
  harnesses: 'bdsm_fetish',
  collars: 'bdsm_fetish',
  fetish_gear: 'bdsm_fetish',
  jockstraps: 'underwear',
  thongs: 'underwear',
  lingerie: 'underwear',
  underwear: 'underwear',
  swimwear: 'swimwear',
  socks: 'apparel',
  outerwear: 'apparel',
  bodywear: 'apparel',
  footwear: 'apparel',
  headwear: 'apparel',
  bottoms: 'apparel',
  tops: 'apparel',
  accessories: 'apparel',
  apparel: 'apparel',
  jewelry: 'jewelry',
  film: 'books_art',
  books: 'books_art',
  calendars: 'books_art',
  art: 'books_art',
  home_goods: 'home',
  grooming: 'hygiene',
  services: 'services',
  other: 'other',
}

export const SAFETY_CATEGORY_GROUPS = new Set([
  'anal_toys',
  'dildos',
  'masturbators',
  'vibrators',
  'cock_rings',
  'chastity',
  'pumps',
  'lubes',
  'poppers',
  'safer_sex',
  'sex_toys',
  'pup_play',
  'bondage',
  'impact_play',
  'gags',
  'hoods_masks',
  'fetish_gear',
])

const GROUP_ALIASES: Record<string, string> = {
  lubricants: 'lubes',
  condoms: 'safer_sex',
  penis_pumps: 'pumps',
  butt_plugs: 'anal_toys',
  bdsm: 'bondage',
  fetish_wear: 'fetish_gear',
  sex_toy: 'sex_toys',
  clothing: 'apparel',
  t_shirts: 'tops',
  shirts: 'tops',
  pants: 'bottoms',
  shorts: 'bottoms',
  shoes: 'footwear',
  hats: 'headwear',
  necklaces: 'jewelry',
  rings: 'jewelry',
  bracelets: 'jewelry',
  movies: 'film',
  artwork: 'art',
  home_decor: 'home',
  personal_care: 'grooming',
}

export const TAXONOMY_SYSTEM_PROMPT =
  `Classify one marketplace entry using only its supplied product facts and attributed source context.
${CATEGORY_EVIDENCE_POLICY}
Return JSON fields: group (one allowed group), confidence (number 0-1), shipping_fee_probability (number 0-1).
${SHIPPING_FEE_QUESTION}
Shipping fee yes: ${SHIPPING_FEE_CRITERIA.true}
Shipping fee no: ${SHIPPING_FEE_CRITERIA.false}
Use group other when the entry is a shipping fee. Category boundaries:
${Object.entries(CATEGORY_CRITERIA).map(([group, hint]) => `${group}: ${hint}`).join('\n')}
other: Outside these groups or insufficient evidence.
Do not infer sensitive/adult meaning without product evidence. ${SOURCE_CONTEXT_GUIDANCE}`

export interface TaxonomyResult {
  group: string
  confidence: number
  shipping_fee_probability: number | null
}

export function parseTaxonomyResult(raw: unknown): TaxonomyResult {
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw ?? '')
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) throw new Error('model returned no JSON object')
  const parsed = JSON.parse(match[0]) as {
    group?: unknown
    confidence?: unknown
    shipping_fee_probability?: unknown
  }
  const rawGroup = String(parsed.group ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  const group = GROUP_ALIASES[rawGroup] ?? rawGroup
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0)))
  if (!Object.hasOwn(GROUP_DEPARTMENT, group)) throw new Error(`unknown taxonomy group: ${group}`)
  if (!Number.isFinite(confidence)) throw new Error('invalid taxonomy confidence')
  const fee = parsed.shipping_fee_probability
  if (fee != null && (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0 || fee > 1)) {
    throw new Error('invalid shipping fee probability')
  }
  return { group, confidence, shipping_fee_probability: typeof fee === 'number' ? fee : null }
}

export function buildTaxonomyRequest(facts: Record<string, unknown>) {
  const content = JSON.stringify(facts)
  if (content.length > 6000) throw new Error('Taxonomy facts exceed 6000 characters')
  return {
    messages: [
      { role: 'system', content: TAXONOMY_SYSTEM_PROMPT },
      { role: 'user', content },
    ],
    max_tokens: 100,
  }
}

export async function classifyMarketplaceTaxonomy(
  facts: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
): Promise<TaxonomyResult> {
  const account = Deno.env.get('CF_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID')
  const token = Deno.env.get('CF_AI_API_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN')
  if (!account || !token) throw new Error('Cloudflare AI credentials are not configured')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  try {
    const response = await fetcher(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${CF_TAXONOMY_MODEL}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(buildTaxonomyRequest(facts)),
      },
    )
    if (!response.ok) {
      throw new Error(`workers-ai ${response.status}: ${(await response.text()).slice(0, 120)}`)
    }
    const payload = await response.json()
    return parseTaxonomyResult(payload?.result?.response ?? payload?.result)
  } finally {
    clearTimeout(timeout)
  }
}
