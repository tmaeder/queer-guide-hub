# Country data-quality remediation design

## Decision

Countries use `countries.description` as the canonical long-form narrative.
`editorial_long` remains a compatibility mirror for one release, but is not
rendered or scored independently. Editorial, translation, image-relevance and
ambiguous classification decisions require human review; deterministic foreign
key derivations, exact source mappings, provenance stamps and safe image copies
may be applied automatically.

## Publication contract

- Country editorial copy is public only when `enrichment_status.editorial.state`
  is `published`.
- Real countries are indexable only when their identity, hierarchy, coordinates
  and rights-accountability requirements pass.
- Territories are noindex unless an explicit reviewed SEO override is present.
- Review-state prose is preserved in `editorial_drafts` before being retracted
  from public country columns.
- Editorial approval writes the canonical description, compatibility mirror,
  hook, citations, provenance and publication state atomically.

## Quality contract

- The compatibility completeness score measures presence once; it never counts
  the same description through both `description` and `editorial_long`.
- An authenticated `country_quality_health()` RPC reports critical violations,
  dimensional backlogs and country-level issues with an owning queue.
- Critical gates cover identity, editorial leakage, hierarchy, rights,
  indexability, entity-country contradictions, image health and provenance.
- Subjective or genuinely unknown data remains visible as a review backlog or
  explicit terminal disposition, not as a fabricated value.

## Remediation streams

- Map trusted REST Countries subregions to internal regions and reject
  region/continent contradictions.
- Derive event geography from its venue and personality country from birthplace
  city where those relationships are present.
- Self-host valid country images, retain attribution, probe health, detect
  duplicate hashes and queue subjective replacements.
- Extend translations to canonical country descriptions for every shipped UI
  locale; suggestions stay pending until approval and become stale when English
  changes.
- Preserve ILGA as the primary rights source and use the newest available annual
  corroboration report only as a disagreement/freshness signal.
- Reuse existing category and geography queues, distinguishing reviewed
  `other`/unknown outcomes from unexamined records.

## Delivery and acceptance

Observability and publication gating ship first, followed by deterministic
repairs, image health, subjective queues and hard gates. Migrations preserve
before-state or source drafts, do not drop compatibility fields, and are
idempotent. The programme is complete when hard violations are zero and the
country editorial/translation/image/category review queues have been drained;
shipping the workflow alone is not considered content completion.
