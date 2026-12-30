import {
  CATEGORY_POLICY_VERSION,
  shippingFeeVerdict,
} from '../_shared/marketplace-category-policy.ts'
import {
  normalizeSourceContext,
  SOURCE_CONTEXT_VERSION,
} from '../_shared/marketplace-source-context.ts'
import {
  buildTaxonomyRequest,
  type GROUP_DEPARTMENT,
} from '../_shared/marketplace-taxonomy-model.ts'
import {
  buildStagingRelevanceRequest,
  type RelevanceInput,
  type RelevanceResult,
} from '../_shared/marketplace-relevance-model.ts'
import { MARKETPLACE_RELEVANCE_POLICY_VERSION } from '../_shared/marketplace-relevance-policy.ts'
import {
  buildTypeSafeRequest,
  PILOT_QUESTION_VERSION,
  type PilotProduct,
  type readTypeSafeResponse,
  TYPESAFE_MODEL,
} from '../_shared/marketplace-typesafe.ts'

export const MAX_PILOT_ITEMS = 5
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export interface PilotDependencies {
  authorize: (req: Request) => Promise<Response | null>
  loadListings: (ids: string[]) => Promise<unknown[]>
  enabled: () => boolean
  currentModels?: { taxonomy: string; relevance: string }
  model?: string
  classifyTaxonomy: (
    facts: Record<string, unknown>,
  ) => Promise<
    {
      group: keyof typeof GROUP_DEPARTMENT
      confidence: number
      shipping_fee_probability?: number | null
    }
  >
  classifyRelevance: (
    item: RelevanceInput,
  ) => Promise<RelevanceResult>
  classifyTypeSafe: (
    request: ReturnType<typeof buildTypeSafeRequest>,
  ) => Promise<ReturnType<typeof readTypeSafeResponse>>
  headers?: (req: Request) => Record<string, string>
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected a JSON object')
  }
  return value as Record<string, unknown>
}
function text(value: unknown, name: string, max: number, required = false): string {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw new Error(`Invalid ${name} (maximum ${max} characters)`)
  }
  return value
}
export function normalizeProduct(input: unknown): PilotProduct {
  const v = object(input)
  const attributes = v.attributes == null ? {} : object(v.attributes)
  if (JSON.stringify(attributes).length > 1000) throw new Error('attributes exceed 1000 characters')
  return {
    id: text(v.id, 'id', 100, true),
    title: text(v.title, 'title', 300, true),
    description: text(v.description, 'description', 800),
    brand: text(v.brand, 'brand', 200),
    source_category: text(v.source_category ?? v.subcategory, 'source_category', 200),
    attributes,
    source_context: normalizeSourceContext(v.source_context),
  }
}
function relevanceBand(score: number) {
  return score >= 0.8
    ? 'high'
    : score >= 0.4 && score <= 0.7
    ? 'medium'
    : score <= 0.3
    ? 'low'
    : 'uncertain'
}
async function timed<T>(run: () => Promise<T>) {
  const started = performance.now()
  try {
    return {
      status: 'ok' as const,
      result: await run(),
      latency_ms: Math.round(performance.now() - started),
    }
  } catch {
    return {
      status: 'error' as const,
      error: 'provider_failed_or_invalid_response',
      latency_ms: Math.round(performance.now() - started),
    }
  }
}

// Dependencies deliberately expose SELECT + inference only. No writes, claim RPC,
// budget ledger, workflow dispatch, audit insert or automatic scheduler exists here.
export function createPilotHandler(deps: PilotDependencies) {
  return async (req: Request): Promise<Response> => {
    const respond = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: {
          ...deps.headers?.(req),
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      })
    if (req.method === 'OPTIONS') return respond({})
    if (req.method !== 'POST') return respond({ error: 'Use POST' }, 405)
    const denied = await deps.authorize(req)
    if (denied) return denied
    let body: Record<string, unknown>
    let products: PilotProduct[]
    try {
      // Bound the actual streamed bytes, not an untrusted Content-Length header.
      const reader = req.body?.getReader()
      if (!reader) throw new Error('Missing JSON body')
      let bytes = 0, raw = ''
      const decoder = new TextDecoder()
      try {
        while (true) {
          const chunk = await reader.read()
          if (chunk.done) break
          bytes += chunk.value.byteLength
          if (bytes > 32_000) {
            await reader.cancel()
            throw new Error('Request exceeds 32000 bytes')
          }
          raw += decoder.decode(chunk.value, { stream: true })
        }
      } finally {
        reader.releaseLock()
      }
      body = object(JSON.parse(raw + decoder.decode()))
      if (body.execute !== undefined && typeof body.execute !== 'boolean') {
        throw new Error('execute must be boolean')
      }
      if ('dry_run' in body || 'write' in body || 'apply' in body) {
        throw new Error('Pilot has no write mode; use execute to run inference only')
      }
      if (body.execute === true && !deps.enabled()) {
        return respond(
          { error: 'Pilot execution is disabled or provider credentials are missing' },
          503,
        )
      }
      if (('items' in body) === ('listing_ids' in body)) {
        throw new Error('Supply exactly one of items or listing_ids')
      }
      const inputs = body.items ?? body.listing_ids
      if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > MAX_PILOT_ITEMS) {
        throw new Error(`Supply 1-${MAX_PILOT_ITEMS} items or listing IDs`)
      }
      if ('listing_ids' in body) {
        if (
          inputs.some((id) => typeof id !== 'string' || !UUID.test(id)) ||
          new Set(inputs).size !== inputs.length
        ) throw new Error('listing_ids must be unique UUIDs')
        let rows: unknown[]
        try {
          rows = await deps.loadListings(inputs as string[])
        } catch {
          return respond({ error: 'Could not load requested listings' }, 502)
        }
        if (rows.length !== inputs.length) {
          return respond({ error: 'One or more requested listings were not found' }, 404)
        }
        // Listing descriptions may be long. Apply the same explicit cap before
        // either provider; the returned request makes every omission reviewable.
        products = rows.map((row) => {
          const r = object(row)
          return normalizeProduct({
            ...r,
            description: typeof r.description === 'string' ? r.description.slice(0, 800) : '',
            attributes: {}, // Exclude arbitrary imported blobs and private metadata.
          })
        })
      } else products = inputs.map(normalizeProduct)
      if (new Set(products.map((p) => p.id)).size !== products.length) {
        throw new Error('Item IDs must be unique')
      }
    } catch (e) {
      return respond({ error: e instanceof Error ? e.message : 'Invalid request' }, 400)
    }

    const items = await Promise.all(products.map(async (product) => {
      const taxonomyFacts = {
        source_category: product.source_category,
        title: product.title,
        description: product.description,
        attributes: product.attributes,
        source_context: product.source_context ?? [],
      }
      const relevanceFacts = {
        title: product.title,
        description: product.description,
        brand: product.brand,
        category: product.source_category,
        source_context: product.source_context ?? [],
      }
      const typesafeRequest = buildTypeSafeRequest(product, deps.model ?? TYPESAFE_MODEL)
      const requests = {
        current_taxonomy: buildTaxonomyRequest(taxonomyFacts),
        current_relevance: buildStagingRelevanceRequest(relevanceFacts),
        typesafe: typesafeRequest,
      }
      if (body.execute !== true) return { id: product.id, requests }
      const [taxonomy, relevance, typesafe] = await Promise.all([
        timed(() => deps.classifyTaxonomy(taxonomyFacts)),
        timed(() => deps.classifyRelevance(relevanceFacts)),
        timed(() => deps.classifyTypeSafe(typesafeRequest)),
      ])
      const suggestion = typesafe.status === 'ok' ? typesafe.result.suggestion : null
      const currentFee = taxonomy.status === 'ok'
        ? shippingFeeVerdict(taxonomy.result.shipping_fee_probability)
        : 'uncertain'
      const currentGroup = taxonomy.status === 'ok' && currentFee === 'no'
        ? taxonomy.result.group
        : null
      const feeAgrees =
        currentFee !== 'uncertain' && suggestion && suggestion.shipping_fee !== 'uncertain'
          ? currentFee === suggestion.shipping_fee
          : null
      const bothFees = currentFee === 'yes' && suggestion?.shipping_fee === 'yes'
      const categoryAgrees = currentGroup != null && suggestion?.group != null
        ? currentGroup === suggestion.group
        : null
      return {
        id: product.id,
        requests,
        current: {
          taxonomy,
          relevance,
          catalog_suggestion: {
            group: currentGroup,
            shipping_fee: currentFee,
            category_status: currentFee === 'yes'
              ? 'non_product_shipping_fee'
              : currentFee === 'uncertain'
              ? 'uncertain_listing_kind'
              : 'suggestion',
          },
        },
        typesafe,
        comparison: {
          category_agrees: categoryAgrees,
          shipping_fee_agrees: feeAgrees,
          classification_agrees: feeAgrees === true
            ? bothFees || categoryAgrees
            : feeAgrees === false
            ? false
            : null,
          audience_fit_agrees:
            relevance.status === 'ok' && suggestion?.audience_status === 'suggestion' &&
              relevanceBand(relevance.result.relevance_score) !== 'uncertain'
              ? relevanceBand(relevance.result.relevance_score) === suggestion.audience_fit
              : null,
          requires_review: taxonomy.status !== 'ok' || relevance.status !== 'ok' || !suggestion ||
            feeAgrees !== true || (!bothFees && (
              suggestion.category_status !== 'suggestion' ||
              suggestion.audience_status !== 'suggestion' ||
              suggestion.explicit_content === 'uncertain' ||
              taxonomy.result.group !== suggestion.group ||
              relevanceBand(relevance.result.relevance_score) !== suggestion.audience_fit
            )),
        },
      }
    }))
    return respond({
      mode: body.execute === true ? 'comparison' : 'preview',
      writes_performed: 0,
      current_models: deps.currentModels ?? null,
      source_context_version: SOURCE_CONTEXT_VERSION,
      category_policy_version: CATEGORY_POLICY_VERSION,
      policy_version: MARKETPLACE_RELEVANCE_POLICY_VERSION,
      question_version: PILOT_QUESTION_VERSION,
      items,
      note:
        'Suggestions only. Agreement is not evidence of correctness; compare with human labels.',
    })
  }
}
