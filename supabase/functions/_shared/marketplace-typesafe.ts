import {
  CATEGORY_CRITERIA,
  CATEGORY_EVIDENCE_POLICY,
  CLASSIFICATION_THRESHOLDS,
  SHIPPING_FEE_CRITERIA,
  SHIPPING_FEE_QUESTION,
  shippingFeeVerdict,
} from './marketplace-category-policy.ts'
import { normalizeSourceContext, type ProductSourceContext } from './marketplace-source-context.ts'
import { GROUP_DEPARTMENT } from './marketplace-taxonomy-model.ts'
import {
  MARKETPLACE_RELEVANCE_BANDS,
  MARKETPLACE_RELEVANCE_POLICY,
  type RelevanceBand,
} from './marketplace-relevance-policy.ts'

export const TYPESAFE_ENDPOINT = 'https://api.typesafe.ai/v1/systemone'
export const TYPESAFE_MODEL = 'jev-1.14.0'
export const PILOT_QUESTION_VERSION = 'marketplace-typesafe-pilot-v6-audience-evidence'
export const PILOT_THRESHOLDS = CLASSIFICATION_THRESHOLDS

// Use the active model taxonomy, not the older marketplace-categorize buckets.

export interface PilotProduct {
  id: string
  title: string
  description: string
  brand: string
  source_category: string
  attributes: Record<string, unknown>
  source_context?: ProductSourceContext[]
}

export function buildTypeSafeRequest(product: PilotProduct, model = TYPESAFE_MODEL) {
  return {
    model,
    state: {
      product: {
        title: product.title,
        description: product.description,
        brand: product.brand,
        source_category: product.source_category,
        attributes: product.attributes,
        source_context: normalizeSourceContext(product.source_context),
      },
      audience_policy: MARKETPLACE_RELEVANCE_POLICY,
      category_evidence_policy: CATEGORY_EVIDENCE_POLICY,
    },
    questions: {
      shipping_fee: {
        type: 'noul',
        instructions: SHIPPING_FEE_QUESTION,
        criteria: SHIPPING_FEE_CRITERIA,
      },
      category: {
        type: 'choice',
        instructions:
          'Which product group describes `product`? Use `category_evidence_policy` to interpret conflicting evidence.',
        criteria: Object.fromEntries(
          Object.keys(GROUP_DEPARTMENT).filter((k) => k !== 'other').map(
            (k) => [k, CATEGORY_CRITERIA[k]],
          ),
        ),
      },
      category_supported: {
        type: 'noul',
        instructions:
          'Do the supplied facts identify a product in one of these product groups under `category_evidence_policy`?',
        criteria: {
          true: Object.values(CATEGORY_CRITERIA).join(' '),
          false:
            'The product is outside these groups, or its function cannot be identified from the supplied facts.',
        },
      },
      audience_fit: {
        type: 'choice',
        instructions: 'Which audience-fit band describes `product` under `audience_policy`?',
        criteria: MARKETPLACE_RELEVANCE_BANDS,
      },
      explicit_content: {
        type: 'noul',
        instructions: 'Does the supplied product text contain sexually explicit descriptions?',
        criteria: {
          true: 'Graphic descriptions of sexual acts or genitals.',
          false:
            'Ordinary clothing, pride themes, or neutral product descriptions without graphic sexual detail.',
        },
      },
    },
  }
}

export type TypeSafeRequest = ReturnType<typeof buildTypeSafeRequest>
interface ChoiceAnswer {
  type: 'choice'
  choice: string
  confidence: number
  probabilities: Record<string, number>
}
interface NoulAnswer {
  type: 'noul'
  noul: number
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('TypeSafe returned an invalid object')
  }
  return value as Record<string, unknown>
}
function probability(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('TypeSafe returned an invalid probability')
  }
  return value
}
function choice(value: unknown, options: string[]): ChoiceAnswer {
  const v = record(value), probabilities = record(v.probabilities)
  if (
    v.type !== 'choice' || typeof v.choice !== 'string' || !options.includes(v.choice) ||
    Object.keys(probabilities).length !== options.length
  ) throw new Error('TypeSafe returned an invalid choice')
  const distribution = Object.fromEntries(options.map((k) => [k, probability(probabilities[k])]))
  const sum = Object.values(distribution).reduce((a, b) => a + b, 0)
  if (
    Math.abs(sum - 1) > 0.02 || distribution[v.choice] < Math.max(...Object.values(distribution))
  ) throw new Error('TypeSafe returned an inconsistent distribution')
  return {
    type: 'choice',
    choice: v.choice,
    confidence: probability(v.confidence),
    probabilities: distribution,
  }
}
function noul(value: unknown): NoulAnswer {
  const v = record(value)
  if (v.type !== 'noul') throw new Error('TypeSafe returned an invalid Noul')
  return { type: 'noul', noul: probability(v.noul) }
}
export function readTypeSafeResponse(raw: unknown, request: TypeSafeRequest) {
  const v = record(raw), answers = record(v.answers), usage = record(v.usage)
  if (typeof v.model !== 'string' || !v.model) throw new Error('TypeSafe returned no model')
  for (const k of ['input_tokens', 'output_tokens']) {
    if (!Number.isSafeInteger(usage[k]) || Number(usage[k]) < 0) {
      throw new Error('TypeSafe returned invalid usage')
    }
  }
  const category = choice(answers.category, Object.keys(request.questions.category.criteria))
  const supported = noul(answers.category_supported)
  const audience = choice(answers.audience_fit, Object.keys(MARKETPLACE_RELEVANCE_BANDS))
  const explicit = noul(answers.explicit_content)
  const fee = noul(answers.shipping_fee)
  const shippingFee = shippingFeeVerdict(fee.noul)
  const categoryReady = shippingFee === 'no' && supported.noul >= PILOT_THRESHOLDS.yes &&
    category.probabilities[category.choice] >= PILOT_THRESHOLDS.categoryProbability
  return {
    model: v.model,
    usage: { input_tokens: Number(usage.input_tokens), output_tokens: Number(usage.output_tokens) },
    answers: {
      category,
      category_supported: supported,
      shipping_fee: fee,
      audience_fit: audience,
      explicit_content: explicit,
    },
    suggestion: {
      group: categoryReady ? category.choice : null,
      shipping_fee: shippingFee,
      category_status: shippingFee === 'yes'
        ? 'non_product_shipping_fee'
        : shippingFee === 'uncertain'
        ? 'uncertain_listing_kind'
        : categoryReady
        ? 'suggestion'
        : supported.noul <= PILOT_THRESHOLDS.no
        ? 'unsupported'
        : 'uncertain',
      audience_fit: audience.choice as RelevanceBand,
      audience_status: audience.probabilities[audience.choice] >= PILOT_THRESHOLDS.yes
        ? 'suggestion'
        : 'uncertain',
      explicit_content: explicit.noul >= PILOT_THRESHOLDS.yes
        ? 'yes'
        : explicit.noul <= PILOT_THRESHOLDS.no
        ? 'no'
        : 'uncertain',
    },
  }
}

export async function callTypeSafe(
  request: TypeSafeRequest,
  apiKey: string,
  fetcher: typeof fetch = fetch,
) {
  if (!apiKey.trim()) throw new Error('TYPESAFE_API_KEY is not configured')
  const response = await fetcher(TYPESAFE_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(20_000),
  })
  // Never echo provider bodies: they may contain submitted product data.
  if (!response.ok) throw new Error(`TypeSafe HTTP ${response.status}`)
  return readTypeSafeResponse(await response.json(), request)
}
