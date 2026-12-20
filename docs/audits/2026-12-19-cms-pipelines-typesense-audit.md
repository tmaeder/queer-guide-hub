# CMS, ingestion and Typesense audit (2026-12-19)

Scope: what the repository shows. Numbers marked *(CLAUDE.md)* are taken from
recorded measurements, not re-measured in this pass. Everything else was read
from code in this commit.

## 1. Infrastructure and hard limits

| Layer | Limit | Source |
|---|---|---|
| Supabase PostgREST | `statement_timeout` 8 s on `authenticator`; `service_role` inherits it | CLAUDE.md, tag hygiene entries |
| pg_cron jobs | ~120 s per command | CLAUDE.md (nightly cron ceiling) |
| Edge functions | 546 s wall, 150 s idle (504 IDLE_TIMEOUT) | CLAUDE.md (`city_alias_harvest`) |
| `search_reindex_drain` | hard-clamped to 400 rows/min | CLAUDE.md |
| Entity UPDATE cost | ~0.3–1 s/row on `events` once triggers run; batches capped 300 | CLAUDE.md |
| DB disk | ~21 GB, disk-constrained; `content_revisions` ~3.6 GB | CLAUDE.md |
| pg_net responses | retained ~6 h | CLAUDE.md |
| Cloudflare Workers | 100k req/day free cap hit when billing lapsed; 50 subrequests/invocation on Free | CLAUDE.md |
| Typesense | Self-hosted on a NAS, reached only through the `TYPESENSE_NAS` VPC service binding over a Cloudflare Tunnel | `workers/search-proxy/wrangler.toml`, README |
| Typesense sync | A document Typesense rejects (`success !== true`) was never acknowledged, so it was re-claimed every 2 minutes forever and the cron threw on every run. **Fixed in `99991797679112`:** rejections are recorded per revision with backoff (2/4/8/16 min), the fifth quarantines the row, a new write clears it, and the health check lists quarantined rows. | Fixed |
| Typesense vectors | 1,024-dim BGE-M3 in `queer_guide_semantic_v1` | README |
| LLM | NVIDIA free tier (rate bucket 32 rpm) then Cloudflare Workers AI; `llm_budget` caps | CLAUDE.md |

## 2. Content model (summary)

The system of record is Postgres. Typed tables: `venues`, `events`, `hotels`,
`organizations`, `personalities`, `news_articles`, `marketplace_listings`,
`marketplace_brands`, `unified_tags`, `guides`, `milestones`, `competitions*`,
plus the geo spine (`geo_places` + `countries`, `cities`, `queer_villages`,
landmarks). Relations:

- Geo: entity `country_id`/`city_id` → `cities` → `countries`; villages and
  landmarks parent on cities via `geo_places.parent_id`.
- Business spine: typed business tables → `organizations.organization_id`.
- Tags: polymorphic `unified_tag_assignments(tag_id, entity_id, entity_type)`.
- Guides: polymorphic `guide_picks` keyed by search vocabulary.
- Dedup: `duplicate_of_id` on every merge-capable table; audits in
  `entity_merge_audit` / `venue_merge_audit` / `city_merge_audit`.
- Search: `search_documents` (derived, one row per entity, `doc_id` =
  `<type>:<uuid>`) → `typesense_search_changes` → Typesense
  `queer_guide_public_v1`.

## 3. Automations (relevant to this audit)

| Job | Trigger | Target | Idempotency / failure handling |
|---|---|---|---|
| `source-*` → `pipeline-*` stages | pg_cron + `admin_automations` | `ingestion_staging` → `commit_*_staging_batch` | Staging state machine, auto-pause after 3 failures |
| `dedup_truth_sweep` | pg_cron daily | 12 merge cores | Open-pair unique index; rejected pairs remembered; reversible (`schema:1`) |
| `run_dedup_review_autoapprove` | every few minutes (`dedup_review_autoapprove`) | open dedup pairs with confidence > 0.70; venues and events also need an auto-eligible identity signal, cities ≥ 0.95, personalities never | Writes `status`, never a new status |
| `search_reindex_drain` | every minute | `search_documents` | Append-only queue |
| Typesense sync | Worker cron `*/1` | `queer_guide_public_v1` | Lease + revision acknowledgement |
| Typesense semantic sync | same cron | `queer_guide_semantic_v1` | Acknowledges applied revisions only |

## 4. Gaps

| Area | Finding | Severity |
|---|---|---|
| Typesense use | Used for search, autocomplete, hybrid and "similar" only. Nothing uses its typo tolerance to find duplicates. | Medium |
| Typesense coverage | It holds public documents only. Safety-gated, closed and dead rows are deleted from it, and staging rows never reach it. It cannot be a dedup source of truth or auto-merge. | Design constraint |
| Typesense sync | A document Typesense rejects (`success !== true`) is never acknowledged, so it is re-claimed every 2 minutes forever and the cron throws on every run. No attempt counter and no quarantine. | Medium |
| Typesense capacity | NAS RAM, disk and Typesense version are not in the repo. Vector collection size cannot be checked against them. | Unknown |
| Dedup recall | The Postgres sweep keys on despaced exact names. One-letter typos ("Silverado" / "Silverrado") never meet in a blocking key. | Medium |

Earlier gap findings on validation, provenance, quarantine and reversibility
are already built and recorded in CLAUDE.md (dedup truth engine, review
queue guards, merge reversibility, content revisions). They are not repeated.

## 5. Pipeline design (what exists, and the one addition)

```
source fetch → normalize → validate → dedup (Postgres, owns merges)
  → quality → review gate → commit → search_documents → Typesense
                                   ↘ Typesense typo pass (new, review-only)
```

Confidence tiers already in use: the sweep auto-merges on a second signal; the
review queue auto-approves above 0.70 except for venues, events, cities and
personalities (see the table above); refused pairs are remembered as `rejected`.
(This section said "≥0.95" until 2026-12-20. That was wrong, and it let 8
Typesense organization pairs at 0.75 auto-merge.)

The new Typesense pass adds candidates only:

| Arm | Rule | Confidence |
|---|---|---|
| `despace` + near | same city, same despaced name, 0 < distance < 150 m | 0.70 |
| `despace` | same city, same despaced name, no usable distance | 0.65 |
| `typo` + near | name ≥ 8 chars, edit distance 1, < 150 m; not a trailing-number branch | 0.60 |
| `typo` | as above, no usable distance | 0.55 |
| refused | other city, > 300 m apart, name < 4 chars, other type | — |

All rows are capped at 0.70, so `run_dedup_review_autoapprove` (which takes > 0.70) leaves them for a human. A distance of
exactly 0 m is treated as unknown, because city-centroid placeholders share a
point. Events are excluded: same-title events in one city are usually a
recurring series.

## 6. Unknowns / needs verification

1. Typesense version, RAM and disk on the NAS.
2. Whether `TYPESENSE_URL` admin access is still the private connection used by `seed-typesense.mjs`.
3. The exact field schema of `queer_guide_public_v1` (the seeder only creates the pilot collection).
4. Current Workers plan (affects subrequest limits for any Worker-side matching).
5. Live counts of open `dedup_review_queue` rows before the first apply.
