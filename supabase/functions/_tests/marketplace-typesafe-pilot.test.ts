import {
  CATEGORY_CRITERIA,
  CATEGORY_EVIDENCE_POLICY,
  SHIPPING_FEE_QUESTION,
  shippingFeeVerdict,
} from '../_shared/marketplace-category-policy.ts'
import { normalizeSourceContext } from '../_shared/marketplace-source-context.ts'
import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  buildTypeSafeRequest,
  callTypeSafe,
  type PilotProduct,
  readTypeSafeResponse,
  TYPESAFE_ENDPOINT,
} from '../_shared/marketplace-typesafe.ts'
import {
  MARKETPLACE_NUMERIC_RELEVANCE_SYSTEM,
  MARKETPLACE_RELEVANCE_BANDS,
  MARKETPLACE_RELEVANCE_POLICY,
} from '../_shared/marketplace-relevance-policy.ts'
import { MARKETPLACE_RELEVANCE_SYSTEM } from '../_shared/prompts/marketplace-relevance.ts'
import {
  buildStagingRelevanceRequest,
  parseMarketplaceRelevanceResult,
  STAGING_RELEVANCE_SYSTEM,
} from '../_shared/marketplace-relevance-model.ts'
import { buildTaxonomyRequest, parseTaxonomyResult } from '../_shared/marketplace-taxonomy-model.ts'
import {
  createPilotHandler,
  normalizeProduct,
  type PilotDependencies,
} from '../marketplace-classification-pilot/handler.ts'

const product: PilotProduct = {
  id: 'fixture-harness',
  title: 'Leather body harness',
  description: 'Harness for fetish wear.',
  brand: 'Example',
  source_category: 'harnesses',
  attributes: {},
}
function typeSafeRaw() {
  const request = buildTypeSafeRequest(product)
  return {
    model: request.model,
    usage: { input_tokens: 250, output_tokens: 30 },
    answers: {
      shipping_fee: { type: 'noul', noul: 0.02 },
      category: {
        type: 'choice',
        choice: 'harnesses',
        confidence: 0.1,
        probabilities: Object.fromEntries(
          Object.keys(request.questions.category.criteria).map((k) => [
            k,
            k === 'harnesses'
              ? 0.9
              : 0.1 / (Object.keys(request.questions.category.criteria).length - 1),
          ]),
        ),
      },
      category_supported: { type: 'noul', noul: 0.95 },
      audience_fit: {
        type: 'choice',
        choice: 'high',
        confidence: 0.9,
        probabilities: { high: 0.9, medium: 0.08, low: 0.02 },
      },
      explicit_content: { type: 'noul', noul: 0.1 },
    },
  }
}
function deps(overrides: Partial<PilotDependencies> = {}): PilotDependencies {
  return {
    authorize: async () => null,
    loadListings: () => {
      throw new Error('unexpected database read')
    },
    enabled: () => true,
    classifyTaxonomy: async () => ({
      group: 'harnesses',
      confidence: 0.9,
      shipping_fee_probability: 0.02,
    }),
    classifyRelevance: async () => ({
      queer_relevant: true,
      relevance_score: 0.9,
      confidence: 0.8,
      reasoning: 'Scene product',
      suggested_tags: [],
      sensitivity_flags: [],
    }),
    classifyTypeSafe: async (request) => readTypeSafeResponse(typeSafeRaw(), request),
    ...overrides,
  }
}
const post = (body: unknown) =>
  new Request('http://localhost/pilot', { method: 'POST', body: JSON.stringify(body) })

Deno.test('staging, batch and TypeSafe use the same relevance policy', () => {
  assert(STAGING_RELEVANCE_SYSTEM.includes(MARKETPLACE_RELEVANCE_POLICY))
  assert(MARKETPLACE_NUMERIC_RELEVANCE_SYSTEM.includes(MARKETPLACE_RELEVANCE_POLICY))
  assert(MARKETPLACE_RELEVANCE_SYSTEM.includes(MARKETPLACE_RELEVANCE_POLICY))
  assertEquals(buildTypeSafeRequest(product).state.audience_policy, MARKETPLACE_RELEVANCE_POLICY)
})
Deno.test('preview calls no inference or database and exposes exact payloads without keys', async () => {
  const fail = () => {
    throw new Error('inference must not run')
  }
  const handler = createPilotHandler(
    deps({
      enabled: () => false,
      classifyTaxonomy: fail,
      classifyRelevance: fail,
      classifyTypeSafe: fail,
    }),
  )
  const response = await handler(post({ items: [product] }))
  assertEquals(response.status, 200)
  assertEquals(response.headers.get('cache-control'), 'no-store')
  const body = await response.json()
  assertEquals(body.mode, 'preview')
  assertEquals(body.writes_performed, 0)
  assertEquals(body.items[0].requests.typesafe, buildTypeSafeRequest(product))
  assertEquals(
    body.items[0].requests.current_taxonomy.messages[1].content,
    JSON.stringify({
      source_category: product.source_category,
      title: product.title,
      description: product.description,
      attributes: {},
      source_context: [],
    }),
  )
  assert(!JSON.stringify(body).includes('Authorization'))
})
Deno.test('unauthorized request cannot read listings or invoke providers', async () => {
  const handler = createPilotHandler(
    deps({ authorize: async () => new Response('denied', { status: 403 }) }),
  )
  assertEquals(
    (await handler(post({ listing_ids: ['b1672628-7367-4abb-a572-123456789abc'], execute: true })))
      .status,
    403,
  )
})
Deno.test('execution disabled remains disabled despite caller flags', async () => {
  const handler = createPilotHandler(deps({ enabled: () => false }))
  assertEquals((await handler(post({ items: [product], execute: true }))).status, 503)
})
Deno.test('invalid, duplicate, ambiguous and over-limit inputs fail before inference', async () => {
  const fail = () => {
    throw new Error('must not run')
  }
  const handler = createPilotHandler(
    deps({ classifyTypeSafe: fail, classifyRelevance: fail, classifyTaxonomy: fail }),
  )
  for (
    const body of [
      { items: [] },
      { items: Array(6).fill(product) },
      { items: [product, product] },
      { items: [product], listing_ids: [] },
      { listing_ids: ['not-a-uuid'] },
      { items: [product], execute: 'false' },
      { items: [product], write: true },
      { items: [{ ...product, description: 'x'.repeat(801) }] },
    ]
  ) assertEquals((await handler(post(body))).status, 400, JSON.stringify(body))
  assertEquals(
    (await handler(
      new Request('http://localhost/pilot', { method: 'POST', body: 'x'.repeat(32_001) }),
    )).status,
    400,
  )
})
Deno.test('listing read is explicit, bounded and excludes imported attributes', async () => {
  const id = 'b1672628-7367-4abb-a572-123456789abc'
  const handler = createPilotHandler(deps({
    loadListings: async (ids) => {
      assertEquals(ids, [id])
      return [{
        ...product,
        id,
        description: 'x'.repeat(2000),
        attributes: { private_blob: 'secret' },
      }]
    },
  }))
  const body = await (await handler(post({ listing_ids: [id] }))).json()
  assertEquals(body.items[0].requests.typesafe.state.product.description.length, 800)
  assertEquals(body.items[0].requests.typesafe.state.product.attributes, {})
})
Deno.test('missing selected listing is a 404 rather than a partial pilot', async () => {
  const handler = createPilotHandler(deps({ loadListings: async () => [] }))
  assertEquals(
    (await handler(post({ listing_ids: ['b1672628-7367-4abb-a572-123456789abc'] }))).status,
    404,
  )
})
Deno.test('successful comparison returns suggestions, distributions, usage and no writes', async () => {
  const body = await (await createPilotHandler(deps())(post({ items: [product], execute: true })))
    .json()
  assertEquals(body.writes_performed, 0)
  assertEquals(body.items[0].comparison, {
    category_agrees: true,
    shipping_fee_agrees: true,
    classification_agrees: true,
    audience_fit_agrees: true,
    requires_review: false,
  })
  assertEquals(body.items[0].typesafe.result.usage.input_tokens, 250)
  // A concentrated top probability, not the separate confidence field, drives the suggestion.
  assertEquals(body.items[0].typesafe.result.suggestion.group, 'harnesses')
})
Deno.test('independent provider failures stay errors and preserve successful counterpart', async () => {
  for (const provider of ['classifyTaxonomy', 'classifyRelevance', 'classifyTypeSafe'] as const) {
    const body = await (await createPilotHandler(deps({
      [provider]: async () => {
        throw new Error('SECRET upstream body')
      },
    }))(post({ items: [product], execute: true }))).json()
    assertEquals(body.items[0].comparison.requires_review, true)
    assert(!JSON.stringify(body).includes('SECRET'))
    if (provider === 'classifyTypeSafe') {
      assertEquals(body.items[0].comparison.category_agrees, null)
      assertEquals(body.items[0].current.taxonomy.status, 'ok')
    } else assertEquals(body.items[0].typesafe.status, 'ok')
  }
})
Deno.test('disagreement and gaps in legacy relevance scores are reviewable', async () => {
  const d = deps()
  const original = d.classifyRelevance
  d.classifyRelevance = async (item) => ({ ...await original(item), relevance_score: 0.75 })
  d.classifyTaxonomy = async () => ({
    group: 'accessories',
    confidence: 0.9,
    shipping_fee_probability: 0.02,
  })
  const body = await (await createPilotHandler(d)(post({ items: [product], execute: true }))).json()
  assertEquals(body.items[0].comparison, {
    category_agrees: false,
    shipping_fee_agrees: true,
    classification_agrees: false,
    audience_fit_agrees: null,
    requires_review: true,
  })
})
Deno.test('unsupported and uncertain category matches never manufacture a suggestion', () => {
  for (const [p, status] of [[0.1, 'unsupported'], [0.5, 'uncertain']] as const) {
    const raw = typeSafeRaw()
    raw.answers.category_supported.noul = p
    const result = readTypeSafeResponse(raw, buildTypeSafeRequest(product))
    assertEquals(result.suggestion.group, null)
    assertEquals(result.suggestion.category_status, status)
  }
})
Deno.test('malformed TypeSafe responses fail rather than defaulting to irrelevant', () => {
  const request = buildTypeSafeRequest(product)
  for (
    const mutate of [
      (r: ReturnType<typeof typeSafeRaw>) => {
        r.answers.category_supported.noul = NaN
      },
      (r: ReturnType<typeof typeSafeRaw>) => {
        r.answers.audience_fit.probabilities.high = 2
      },
      (r: ReturnType<typeof typeSafeRaw>) => {
        r.answers.category.choice = 'not-a-group'
      },
      (r: ReturnType<typeof typeSafeRaw>) => {
        r.usage.input_tokens = -1
      },
    ]
  ) {
    const raw = typeSafeRaw()
    mutate(raw)
    assertThrows(() => readTypeSafeResponse(raw, request))
  }
  assertThrows(() => readTypeSafeResponse({ answers: {} }, request))
})
Deno.test('TypeSafe uses documented HTTP schema, server-side bearer, timeout and strict response', async () => {
  const request = buildTypeSafeRequest(product)
  let called = false
  const mock: typeof fetch = async (url, init) => {
    called = true
    assertEquals(url, TYPESAFE_ENDPOINT)
    const options = init as { headers?: HeadersInit; body?: unknown; signal?: unknown }
    assertEquals(new Headers(options.headers).get('Authorization'), 'Bearer test-key')
    assertEquals(JSON.parse(String(options.body)), request)
    assert(options.signal)
    return Response.json(typeSafeRaw())
  }
  const result = await callTypeSafe(request, 'test-key', mock)
  assert(called)
  assertEquals(result.suggestion.group, 'harnesses')
  await assertRejects(() => callTypeSafe(request, '', mock), Error, 'not configured')
  await assertRejects(
    () =>
      callTypeSafe(request, 'test-key', async () => new Response('private body', { status: 429 })),
    Error,
    'HTTP 429',
  )
})
Deno.test('staging audience fit is separate from certainty and ignores inconsistent model boolean', () => {
  const result = parseMarketplaceRelevanceResult({
    result: { response: { relevance_score: 0.1, confidence: 0.99, queer_relevant: true } },
  })
  assertEquals(result.relevance_score, 0.1)
  assertEquals(result.confidence, 0.99)
  assertEquals(result.queer_relevant, false)
  assertThrows(() => parseMarketplaceRelevanceResult({ result: { response: { confidence: 0.9 } } }))
})
Deno.test('active taxonomy rejects prototype keys and malformed confidence', () => {
  assertThrows(() => parseTaxonomyResult({ group: 'constructor', confidence: 0.9 }))
  assertThrows(() => parseTaxonomyResult({ group: 'harnesses', confidence: 'oops' }))
})
Deno.test('sample attributes and missing product title are bounded before any provider', () => {
  assertThrows(() => normalizeProduct({ ...product, title: '' }))
  assertThrows(() => normalizeProduct({ ...product, attributes: { blob: 'x'.repeat(1001) } }))
})

Deno.test('uncertain audience and explicitness remain visible for review', () => {
  const raw = typeSafeRaw()
  raw.answers.audience_fit.probabilities = { high: 0.5, medium: 0.3, low: 0.2 }
  raw.answers.explicit_content.noul = 0.5
  const result = readTypeSafeResponse(raw, buildTypeSafeRequest(product))
  assertEquals(result.suggestion.audience_status, 'uncertain')
  assertEquals(result.suggestion.explicit_content, 'uncertain')
})
Deno.test('every active taxonomy option has concrete TypeSafe criteria', () => {
  for (const hint of Object.values(buildTypeSafeRequest(product).questions.category.criteria)) {
    assert(typeof hint === 'string' && hint.length > 5)
  }
})

Deno.test('source context allowlists fields and strips operational and staff tags', () => {
  const context = normalizeSourceContext([{
    source_slug: 'merchant',
    source_url: 'https://merchant.example/products/item',
    product_type: 'Harnesses',
    tags: [
      'Leather',
      'price-discount',
      'R_MS-Wendy',
      '260521',
      'May26',
      'Original',
      'TryNowAutomated',
      'Pup Play',
      'leather',
    ],
    customer_email: 'private@example.com',
    raw: { secret: 'do not send' },
  }])
  assertEquals(context, [{
    source_slug: 'merchant',
    source_url: 'https://merchant.example/products/item',
    product_type: 'Harnesses',
    tags: ['leather', 'Pup Play'],
  }])
})
Deno.test('Shopify JSON tags and WooCommerce names share a bounded public shape', () => {
  const a = normalizeSourceContext([{
    source_slug: 'shopify',
    tags: '["Fetish_SM-Zubehör","Sale"]',
  }])
  const b = normalizeSourceContext([{
    source_slug: 'woo',
    tags: [{ id: 1, name: 'Leather', link: 'private', extra: 'secret' }],
  }])
  assertEquals(a[0].tags, ['Fetish_SM-Zubehör'])
  assertEquals(b[0].tags, ['Leather'])
  assert(!JSON.stringify(b).includes('secret'))
  assertThrows(() => normalizeSourceContext(Array(4).fill({ source_slug: 'shop' })))
  assertThrows(() =>
    normalizeSourceContext([{
      source_slug: 'shop',
      source_url: 'https://u:password@example.com/product',
    }])
  )
  assertThrows(() =>
    normalizeSourceContext([{
      source_slug: 'shop',
      source_url: 'https://example.com/product?token=secret',
    }])
  )
  assertThrows(() => normalizeSourceContext([{ source_slug: 'shop', tags: '[broken' }]))
})
Deno.test('both current classifiers and TypeSafe receive identical product source context', async () => {
  const source_context = normalizeSourceContext([{
    source_slug: 'merchant',
    source_url: 'https://example.com/product',
    product_type: 'Harness',
    tags: ['Pup Play', 'Leather'],
  }])
  let taxonomySeen = false, relevanceSeen = false, typesafeSeen = false
  const defaults = deps()
  const handler = createPilotHandler(deps({
    classifyTaxonomy: async (facts) => {
      assertEquals(facts.source_context, source_context)
      taxonomySeen = true
      return await defaults.classifyTaxonomy(facts)
    },
    classifyRelevance: async (item) => {
      assertEquals(item.source_context, source_context)
      relevanceSeen = true
      assert(
        buildStagingRelevanceRequest(item).messages[1].content.includes(
          JSON.stringify(source_context),
        ),
      )
      return await defaults.classifyRelevance(item)
    },
    classifyTypeSafe: async (request) => {
      assertEquals(request.state.product.source_context, source_context)
      typesafeSeen = true
      return await defaults.classifyTypeSafe(request)
    },
  }))
  const response = await handler(post({ items: [{ ...product, source_context }], execute: true }))
  assertEquals(response.status, 200)
  assert(taxonomySeen && relevanceSeen && typesafeSeen)
  const body = await response.json()
  assertEquals(
    JSON.parse(body.items[0].requests.current_taxonomy.messages[1].content).source_context,
    body.items[0].requests.typesafe.state.product.source_context,
  )
  assertEquals(body.writes_performed, 0)
})
Deno.test('listing path preserves allowlisted context while excluding raw attributes', async () => {
  const handler = createPilotHandler(deps({
    loadListings: async () => [{
      ...product,
      id: '11111111-1111-4111-8111-111111111111',
      attributes: { private: 'secret' },
      source_context: [{
        source_slug: 'merchant',
        product_type: 'Harness',
        tags: ['Leather'],
        raw: { secret: 'private' },
      }],
    }],
  }))
  const body =
    await (await handler(post({ listing_ids: ['11111111-1111-4111-8111-111111111111'] }))).json()
  assertEquals(body.items[0].requests.typesafe.state.product.source_context[0].tags, ['Leather'])
  assert(!JSON.stringify(body).includes('secret'))
})

Deno.test('taxonomy input is intact JSON or an explicit size error', () => {
  const facts = {
    title: 'Product',
    description: 'x'.repeat(3000),
    source_context: [{ source_slug: 'merchant', tags: ['Leather'] }],
  }
  assertEquals(JSON.parse(buildTaxonomyRequest(facts).messages[1].content), facts)
  assertThrows(() => buildTaxonomyRequest({ description: 'x'.repeat(6001) }))
})

Deno.test('both provider requests use the expanded shared accessory boundaries and fee question', () => {
  const ts = buildTypeSafeRequest(product)
  assertEquals(ts.questions.category.criteria.accessories, CATEGORY_CRITERIA.accessories)
  assertEquals(ts.questions.shipping_fee.instructions, SHIPPING_FEE_QUESTION)
  const prompt = buildTaxonomyRequest({ title: 'Product' }).messages[0].content
  assert(prompt.includes(CATEGORY_CRITERIA.accessories))
  assert(prompt.includes(SHIPPING_FEE_QUESTION))
  assert(prompt.includes(CATEGORY_CRITERIA.lubes))
  assert(prompt.includes(CATEGORY_CRITERIA.services))
})
Deno.test('shipping fee probability has an explicit uncertain band and unknown is never no', () => {
  assertEquals(shippingFeeVerdict(0.99), 'yes')
  assertEquals(shippingFeeVerdict(0.01), 'no')
  assertEquals(shippingFeeVerdict(0.5), 'uncertain')
  assertEquals(shippingFeeVerdict(null), 'uncertain')
  assertEquals(shippingFeeVerdict(undefined), 'uncertain')
  assertEquals(shippingFeeVerdict(NaN), 'uncertain')
})
Deno.test('TypeSafe fee judgment suppresses even a confident category choice', () => {
  const raw = typeSafeRaw()
  raw.answers.shipping_fee.noul = 0.99
  const result = readTypeSafeResponse(raw, buildTypeSafeRequest(product))
  assertEquals(result.suggestion.group, null)
  assertEquals(result.suggestion.category_status, 'non_product_shipping_fee')
  assertEquals(result.suggestion.shipping_fee, 'yes')
  raw.answers.shipping_fee.noul = 0.5
  assertEquals(
    readTypeSafeResponse(raw, buildTypeSafeRequest(product)).suggestion.category_status,
    'uncertain_listing_kind',
  )
})
Deno.test('missing current fee evidence is explicit uncertainty; invalid probability fails', () => {
  assertEquals(
    parseTaxonomyResult({ group: 'services', confidence: 0.9 }).shipping_fee_probability,
    null,
  )
  assertThrows(() =>
    parseTaxonomyResult({ group: 'services', confidence: 0.9, shipping_fee_probability: 2 })
  )
  assertThrows(() =>
    parseTaxonomyResult({ group: 'services', confidence: 0.9, shipping_fee_probability: '0.9' })
  )
})
Deno.test('fee agreement is measured without treating two missing categories as category agreement', async () => {
  const defaults = deps()
  const handler = createPilotHandler(deps({
    classifyTaxonomy: async () => ({
      group: 'other',
      confidence: 0.9,
      shipping_fee_probability: 0.99,
    }),
    classifyTypeSafe: async (request) => {
      const raw = typeSafeRaw()
      raw.answers.shipping_fee.noul = 0.99
      return readTypeSafeResponse(raw, request)
    },
  }))
  const body = await (await handler(post({ items: [product], execute: true }))).json()
  assertEquals(body.items[0].current.catalog_suggestion.group, null)
  assertEquals(body.items[0].comparison.category_agrees, null)
  assertEquals(body.items[0].comparison.shipping_fee_agrees, true)
  assertEquals(body.items[0].comparison.classification_agrees, true)
  assertEquals(body.items[0].comparison.requires_review, false)
  const mismatch = createPilotHandler(deps({
    classifyTaxonomy: defaults.classifyTaxonomy,
    classifyTypeSafe: async (request) => {
      const raw = typeSafeRaw()
      raw.answers.shipping_fee.noul = 0.99
      return readTypeSafeResponse(raw, request)
    },
  }))
  const other = await (await mismatch(post({ items: [product], execute: true }))).json()
  assertEquals(other.items[0].comparison.shipping_fee_agrees, false)
  assertEquals(other.items[0].comparison.requires_review, true)
})

Deno.test('both classifiers share hoodie, jacket and residual apparel boundaries', () => {
  const request = buildTypeSafeRequest(product)
  const prompt = buildTaxonomyRequest({ title: 'Zip-up hoodie' }).messages[0].content
  for (const group of ['tops', 'outerwear', 'apparel']) {
    assertEquals(request.questions.category.criteria[group], CATEGORY_CRITERIA[group])
    assert(prompt.includes(CATEGORY_CRITERIA[group]))
    assert(request.questions.category_supported.criteria.true.includes(CATEGORY_CRITERIA[group]))
  }
  assert(CATEGORY_CRITERIA.tops.includes('Pullover and zip-up hoodies'))
  assert(CATEGORY_CRITERIA.outerwear.includes('hooded jackets'))
  assert(CATEGORY_CRITERIA.apparel.includes('do not override'))
})

Deno.test('contradictory merchant labels remain visible under identical evidence policy', () => {
  const item = {
    ...product,
    title: 'Zip-up hoodie',
    description: 'Cotton fleece sweatshirt with ribbed cuffs and a front zip.',
    source_category: 'Outerwear',
    source_context: [{
      source_slug: 'merchant',
      source_url: '',
      product_type: 'Jacket',
      tags: ['Bomber', 'Outerwear'],
    }],
  }
  const ts = buildTypeSafeRequest(item)
  const cf = buildTaxonomyRequest(item)
  assertEquals(ts.state.category_evidence_policy, CATEGORY_EVIDENCE_POLICY)
  assert(cf.messages[0].content.includes(CATEGORY_EVIDENCE_POLICY))
  assert(ts.questions.category.instructions.includes('category_evidence_policy'))
  assert(ts.questions.category_supported.instructions.includes('category_evidence_policy'))
  assertEquals(ts.state.product.description, item.description)
  assertEquals(ts.state.product.source_category, 'Outerwear')
  assertEquals(ts.state.product.source_context, item.source_context)
  assertEquals(JSON.parse(cf.messages[1].content), item)
})

Deno.test('both providers share explicit theme versus marketing boundaries without keyword overrides', () => {
  const input = {
    ...product,
    title: 'Identity slogan tee',
    description: 'Printed LGBTQ+ slogan on an ordinary cotton shirt.',
  }
  const request = buildTypeSafeRequest(input)
  assertEquals(request.questions.audience_fit.criteria, MARKETPLACE_RELEVANCE_BANDS)
  for (const criterion of Object.values(request.questions.audience_fit.criteria)) {
    assert(STAGING_RELEVANCE_SYSTEM.includes(criterion))
    assert(MARKETPLACE_RELEVANCE_SYSTEM.includes(criterion))
  }
  assertEquals(request.state.product.description, input.description)
  assert(MARKETPLACE_RELEVANCE_BANDS.high.includes('ordinary garment'))
  assert(MARKETPLACE_RELEVANCE_BANDS.low.includes('generic unisex/genderless fit'))
  assert(MARKETPLACE_RELEVANCE_POLICY.includes('not themselves sexually explicit or NSFW'))
})
