# Marketplace classification comparison pilot

Manual, internal/admin-only endpoint. It compares TypeSafe with the **active**
`marketplace-taxonomy-classify` model (product groups, not the older 13-category
`marketplace-categorize` vocabulary) and the staging relevance classifier.

## Shared relevance policy

`_shared/marketplace-relevance-policy.ts` is the versioned source for staging,
batch relevance rescoring, the marketplace branch of general relevance backfill,
and TypeSafe:

| Band | Audience fit | Examples |
| --- | --- | --- |
| High, 0.80–1.00 | Evidenced queer, gender-affirming or kink/scene connection | Pride books, fetish harnesses, pup gear |
| Medium, 0.40–0.70 | Generic intimate products and functional accessories | Lubricant, condoms, toy cleaner |
| Low, 0.00–0.30 | Unrelated commodities, even from a queer retailer | Packaging, ordinary scissors |

Explicitness does not reduce audience fit. A brand/seller alone does not establish
relevance or ownership. Use supplied evidence rather than guessing identity.
Staging now requests `relevance_score` separately from model `confidence`; only
relevance drives the existing relevance threshold. No records are backfilled.
Tag backfill no longer overwrites relevance with its legacy keyword/ownership
heuristic. Its existing `relevance_updated` response counter stays zero.
Existing explicit `trust_sources` editorial overrides and per-source admission
thresholds remain in the ingestion handler; the pilot does not use either bypass.

TypeSafe returns a Choice distribution for audience fit rather than a fabricated
scalar score. Compare bands; legacy scores in the gaps between bands are uncertain.
A category Choice is paired with a Noul for whether any category is supported.
Missing/invalid results and HTTP failures remain errors, never low relevance.
Question wording, probability thresholds and the pinned default model are in
`_shared/marketplace-typesafe.ts`. Thresholds are starting values, not validated
accuracy guarantees. `confidence` is returned separately from option probability.

## Preview (default; no inference charges)

POST to `/functions/v1/marketplace-classification-pilot` using the existing admin
Bearer or internal secret authentication. Example body: `examples.json` beside
this file. It contains synthetic product descriptions and no user data.

Alternatively select explicit catalog records:

```json
{"listing_ids": ["11111111-1111-4111-8111-111111111111"]}
```

Exactly one of `items` or `listing_ids` is required, with 1–5 unique entries.
There is no random selection or queue claim. Listing input uses SELECT only;
descriptions are capped at 800 characters and arbitrary attributes are excluded.
Supplied examples have explicit field limits (title 300, description 800, brand
200, category 200, attributes 1000 serialized characters). Oversized examples
are rejected, not silently truncated. Requests are limited to 32,000 bytes.

Response includes exact current-model and TypeSafe request bodies, policy and
question versions, and `writes_performed: 0`. It contains no provider keys and
uses `Cache-Control: no-store`. Review payloads before executing; save the response
locally if a reproducible evaluation record is needed. Nothing is persisted by
the endpoint.

## Execute manually

Server-side secrets/configuration (never VITE variables):

```dotenv
TYPESAFE_API_KEY= # JEV_API_KEY is also accepted
TYPESAFE_MODEL=jev-1.14.0
TYPESAFE_MARKETPLACE_PILOT_ENABLED=false
# Existing current-classifier credentials:
CF_ACCOUNT_ID=
CF_AI_API_TOKEN=
```

Account/token aliases `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` also work.
Current taxonomy uses `@cf/meta/llama-3.1-8b-instruct-fast`; relevance respects
`CF_AI_MODEL`, with the same model as its default. TypeSafe uses the documented
HTTP API directly, avoiding an additional runtime dependency.

After approval for the data and experimentation budget, set the enable flag to
`true` on the server and add `"execute": true` to a reviewed request body. This
sends only the shown product facts/policy/questions to TypeSafe using
`TYPESAFE_API_KEY`; the current classifiers send their shown payloads to Cloudflare.
Do not submit customer information or private imported metadata as product facts.

Each invocation is capped at 5 TypeSafe calls and 10 current-model calls, with no
retries. Provider calls have timeouts and run alongside each other. There is no
scheduler or cumulative spend ledger; authenticated repeated invocations still
cost money. Keep the flag off outside supervised evaluation. Token usage is
reported for TypeSafe, with per-provider latency and explicit errors; Cloudflare
token usage is not available through the existing classifier helpers.

Results include independent provider outcomes, nullable agreement fields, and
`requires_review` for errors, uncertainty or disagreements. Even agreement never
authorizes publishing, content-rating changes, or applying taxonomy suggestions.
There are no mutations to listings, staging, search documents, classification
queues, budgets or audit tables, and no write/apply mode. Normal ingestion jobs
continue to use the existing classifiers; TypeSafe is not in their execution path.

## Evaluation

Start with the synthetic examples, then a separately approved representative
catalog sample. Suggested policy labels for the synthetic examples are high /
medium / low / high / unknown, respectively; category expectations are harnesses /
lubes / reviewer decision / books / unsupported. These are fixtures, not measured
model outputs. Keep both calibration examples and a held-out sample containing
ambiguous products and negatives. Compare human-reviewed category accuracy,
audience-fit accuracy, disagreement/review rate, errors, latency, and actual
provider billing. Agreement between two models is not ground truth.

Run mocked tests without network or environment permissions:

```sh
deno test --node-modules-dir=none supabase/functions/_tests/marketplace-typesafe-pilot.test.ts
```

The tests validate endpoint isolation, authentication ordering, limits, request
schemas, probability validation, errors, uncertainty, and score/confidence
separation. They do not establish live model quality. No inference was performed
during implementation. Deployment and live evaluation are separate manual steps.

API references: https://api.typesafe.ai/openapi.json and
https://docs.typesafe.ai/models.md (verified 2026-10-28).


## Product-specific source context (v2)

`listing_ids` reads public product-type and product-tag fields from
`marketplace_listing_sources`, with at most three sources per listing. It does
not retrieve the whole raw import. `items` can supply the same `source_context`
array: each source has `source_slug`, `source_url`, `product_type`, and `tags`.
Shopify tag strings/arrays and WooCommerce tag-name objects normalize to the same
shape. Unknown fields, internal ids, staff/automation/date/sales tags are dropped.
Source URLs must not contain credentials, query parameters or fragments.

Limits: 3 sources, 12 tags per source (80 characters each), product type 160,
source slug 80, URL 512, and 2000 serialized characters for the whole context.
Context is attributed merchant evidence, not a verified identity/ownership fact.
The same normalized context reaches the current taxonomy payload, current
relevance payload, and TypeSafe product state. Input exceeding the bounded
current-taxonomy payload is rejected instead of truncating serialized JSON.
The 0.70 suggestion threshold and relevance policy remain unchanged. The new
source-context/question versions are reported in responses for reproducibility.


## Accessory coverage and shipping fees (v3)

`_shared/marketplace-category-policy.ts` holds category descriptions used by both
providers. Accessories cover personal cases, bags, containers, holders and
organizers, including empty intimate-product containers. Lubricant is the
substance; services are standalone customer services. Shipping/handling charges
are assessed separately from all product groups.

TypeSafe adds an independent `shipping_fee` Noul in the same request. The current
model reports `shipping_fee_probability` alongside its category; missing evidence
is `null`, never a negative judgment. At >=0.70 the pilot labels the entry
`non_product_shipping_fee` and withholds its product category; <=0.30 permits the
normal category checks; the middle band is `uncertain_listing_kind` and requires
review. A product that mentions delivery terms or free shipping is not itself a
shipping charge. Shipment insurance is also distinct from postage.

Responses retain raw category results for auditing and expose
`current.catalog_suggestion`, `shipping_fee_agrees`, and `classification_agrees`.
Two excluded fees count as a fee/classification agreement, not as two matching
product categories. No write path or automatic removal is added. Existing
production classifiers and jobs are not deployed as part of these experiments.

## Clothing boundaries (v4)

Both providers share the same clothing definitions in the category policy.
`tops` includes shirts, sweaters, sweatshirts and hoodies, including pullover,
zip-up and cropped styles. `outerwear` includes jackets and coats, including
hooded jackets, bombers and shirt jackets constructed as an outer layer.
A hood, zipper or thick fabric alone does not turn a hoodie into outerwear.
Broad or conflicting merchant labels do not override the described garment.
`apparel` is reserved for garments without an identifiable specific group.
The existing category vocabulary and thresholds are unchanged; these are model
criteria, with no deterministic keyword override. Responses identify category
policy `marketplace-category-v4-clothing` and question version
`marketplace-typesafe-pilot-v4-clothing`.

## Conflicting merchant evidence (v5)

`CATEGORY_EVIDENCE_POLICY` is shared verbatim by the current taxonomy system
prompt and TypeSafe's `state.category_evidence_policy`. Both TypeSafe category
questions explicitly reference it. Specific construction/function in the
description takes precedence over broad title wording and merchant metadata.
Source categories, product types, tags, brand and URLs remain visible for audit
but only fill gaps when compatible with the described item. Repeated merchant
labels do not outweigh concrete product details. Unresolved contradictions
reduce certainty; descriptions that identify a book take precedence over a
garment-like book title. Category boundaries, models, audience policy and
thresholds remain unchanged. Version identifiers are
`marketplace-category-v5-evidence-order` and
`marketplace-typesafe-pilot-v5-evidence-order`.

## Product themes versus marketing (audience policy v2)

Shared audience policy `marketplace-audience-fit-v2-theme-evidence` distinguishes
an item's message or function from who its marketing targets. Explicit LGBTQ+
identity/Pride slogans, flags, graphics and queer subject matter are direct
theme evidence, including a named slogan in an ordinary garment's title.
Specific gender-affirming, drag/ballroom or queer/kink-scene functions also
support high relevance. Generic queer-coded style, masc/daddy vibes, genderless
fit or a queer brand alone leave an otherwise ordinary product low. Generic
intimate products and functional accessories remain medium. An unexplained
design name, rainbow color or merchant Pride tag alone is insufficient.
LGBTQ+ themes are not themselves NSFW. Genuine evidence gaps remain uncertain.
TypeSafe question version is `marketplace-typesafe-pilot-v6-audience-evidence`;
category boundaries, models, thresholds and response contracts are unchanged.
Staging, batch and numeric relevance prompts import the same policy; production
deployments and catalog writes are outside these read-only comparison runs.
