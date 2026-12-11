# DB access and search-sync audit (2026-12-11)

Phase 1 of the "reduce Supabase DB load, simplify sync code" task. Read-only:
nothing in the database or the code was changed to produce this.

**Measurement window.** `pg_stat_statements` and `pg_stat_user_tables` were
last reset at 2026-11-22 12:35 UTC (postmaster start), so cumulative figures
cover **18.8 days** up to 2026-12-11 08:05 UTC. Per-day figures below are
those totals divided by 18.8 unless a row says otherwise.

**Caveat that changes the numbers.** Two migrations landed inside the window:
`99991796678818_search_reindex_upsert_in_place` (2026-12-07, drain stops
deleting and re-inserting rows) and `99991796755517_slow_noop_background_crons`
(2026-12-08). Window averages for the search drain are mostly pre-fix. Where
it matters, post-fix numbers come from `cron.job_run_details` and are labelled.

---

## 1. Paths from Workers / frontend to Postgres

**No Worker or Pages Function opens a direct TCP connection to Postgres.**
`grep` for `pg`, `postgres` and `@neondatabase/serverless` imports finds three
files, all in `scraper/` (GitHub Actions jobs, not Workers):
`scraper/src/db/staging-publisher.ts`, `scraper/scripts/gaycities-sync.ts`,
`scraper/scripts/gaycities-drain.ts`. No `wrangler.toml`/`wrangler.jsonc` in
the repo has a `[[hyperdrive]]` binding.

Everything else goes over HTTP to PostgREST (`/rest/v1/...`):

| Caller | Transport | Role it runs as | Where |
|---|---|---|---|
| Browser SPA | `supabase-js` (`supabase.from/rpc`, `untypedRpc`) | `anon` / `authenticated` (user JWT) | 185 files under `src/` |
| Pages Functions (crawler `<head>`, sitemaps, branding, glossary links, rights export, datasets) | raw `fetch` to `/rest/v1` | `service_role` | `functions/_lib/detail.ts`, `sitemap.ts`, `glossaryVocabulary.ts`, `branding.ts`, `rightsExport.ts`, `datasetJsonLd.ts`, `openWeb.ts`, `hubLinks.ts`, `venuesHeroPreload.ts`, `functions/api/v1/styleguide/prompt.ts` |
| `search-proxy` Worker | `fetch` `/rest/v1/rpc/*` | `service_role` | `workers/search-proxy/src/supabase.ts:18`, `pgSearch.ts`, `pgSynonyms.ts`, `pgTagHierarchy.ts`, `affiliate.ts`, `partnerRegistry.ts` |
| `ingest` Worker (embeddings) | `fetch` `/rest/v1` | `service_role` | `workers/ingest/src/index.ts:287`, `:695` |
| `assistant` Worker | `fetch` `/rest/v1/rpc/*` | `service_role` | `workers/assistant/src/tools.ts` |
| `submit`, `trip-inbox`, `travel-inbox`, `image-ingest`, `snapshot-archiver`, `atproto-handles` Workers | `fetch` `/rest/v1` | `service_role` | `workers/*/src/supabase.ts`, `index.ts` |
| Edge functions (Deno, ~200) | `supabase-js` | `service_role` mostly | `supabase/functions/*` |
| pg_cron (in-database) | SQL; outbound calls via `pg_net` (`automation_http_post`) | `postgres` | `cron.job` |

Connections at the time of measurement (`pg_stat_activity`, client backends):
**51 PostgREST** (`authenticator`: 25 idle, 10 idle in transaction, 8 idle in
transaction (aborted), 8 active), 12 Realtime, 1 Storage, 1 pg_cron, 1
pgbouncer, monitoring. `max_connections` = 160. **Connection count is not the
constraint.** The 8 "idle in transaction (aborted)" PostgREST backends are
unexplained and worth a separate look.

## 2. Hottest queries (top-level statements, 18.8 days)

Grouped by role and target (RPC name, or table for plain selects). "DB-s" is
summed execution time in seconds.

| # | Role | Target | Calls | DB-s | Mean | Caller |
|---|---|---|---:|---:|---:|---|
| 1 | postgres (cron) | `search_reindex_drain(400)` | 27,086 | 211,165 | 7.8 s | cron `* * * * *`. **Post-fix: ~8,000–8,300 s/day** (12-09/12-10), mean 5.6–5.8 s |
| 2 | anon | `personality_public_editorial` | 815,845 | 206,482 | 253 ms | `src/hooks/usePersonalityEditorial.ts:27` (one call per 24-card chunk) |
| 3 | authenticated | `get_admin_review_work_summary` | 68,271 | 120,930 | 1.77 s | `src/hooks/useAdminReview.ts:337`, `:410` (admin only) |
| 4 | anon | `venues` table (67 variants) | 865,832 | 104,932 | 121 ms | SPA lists and map; the `id,slug,name,latitude,longitude` map-pin read alone is 137,343 calls / 53,451 s / 389 ms |
| 5 | service_role | `related_entities` | 264,253 | 95,778 | 362 ms | `workers/search-proxy/src/supabase.ts:129` (`/similar`), `workers/assistant/src/tools.ts:157` |
| 6 | service_role | `venues` table (42 variants) | 630,549 | 69,019 | 110 ms | Pages Functions crawler pages and `sitemap-venues.xml` (27,187 calls at 1.78 s) |
| 7 | anon | `events` table (131 variants) | 537,043 | 68,735 | 128 ms | SPA lists and map |
| 8 | anon | `unified_tags` table (63 variants) | 273,501 | 68,548 | 251 ms | glossary / tag pages |
| 9 | anon | `news_articles` table (31 variants) | 570,519 | 45,411 | 80 ms | news feed |
| 10 | anon | `kink_filter_terms_list` | 93,936 | 45,027 | 479 ms | `src/hooks/useKinkFilterTerms.ts:36`; function is **VOLATILE** SECURITY DEFINER for a near-static list |

Next tier: `find_nearest_airport` (service_role, edge fn `resolve-origin-airport`,
28,813 s), `city_nearest_airports` (anon, 27,689 s, 889 ms), `cities` table
reads (anon+service, ~57,000 s combined), `rpc_venues_ranked` (23,852 s, 1.25 s),
`search_events` (22,980 s), `search_facets` + `search_hybrid` +
`search_autocomplete` (search-proxy, ~53,000 s combined).

Every hot RPC above is `STABLE` (`provolatile = 's'`) except
`kink_filter_terms_list` (`VOLATILE`). This matters for Hyperdrive caching (see
EVALUATION.md).

Not explained, recorded rather than built on: the PostgREST request preamble
(`select set_config('search_path', ...)`) shows **1.30 billion** calls under
`service_role` (~800/s) at 27,652 s total, far more than the ~5 M top-level
`service_role` PostgREST queries. Worth checking before trusting any
"requests per second" figure derived from it.

Worker CPU time: not measured. There is no tool in this session for Workers
analytics; it has to come from the Cloudflare dashboard.

## 3. Every Postgres → search/vector index sync path

The search index **is Postgres**: `search_documents` (682 MB, 234,709 rows) plus
the vector sidecar `search_embeddings` (3.3 GB incl. HNSW). Meilisearch is
gone; there is no Vectorize binding anywhere in the repo.

| # | Path | Mechanism | Where |
|---|---|---|---|
| S1 | Entity write → `search_reindex_queue` | AFTER triggers calling `search_documents_sync()`, which enqueues (append-only, no unique key) | 21 triggers; enqueue cutover `supabase/migrations/20260816090100_search_sync_enqueue_cutover.sql` |
| S2 | Queue → `search_documents` | pg_cron `search_reindex_drain(400)` every minute, per-entity `search_documents_index_*` upserts | `supabase/migrations/99991796678818_search_reindex_upsert_in_place.sql` |
| S3 | Entity text → `content_embeddings` (bge-m3, 1024-d) | **cron polling**: `ingest` Worker `*/5` calls `get_stale_embeddings`, embeds via Workers AI, upserts | `workers/ingest/src/index.ts:244` (scheduled), `:287` (work list), `:695` (upsert); `workers/ingest/wrangler.toml:46` |
| S4 | `content_embeddings` → queue | trigger `trg_search_documents_embedding` (column-scoped) | created in `supabase/migrations/20260531165927_search_documents_sync_embedding_from_content_embeddings.sql` |
| S5 | Embedding repair | pg_cron `search_embeddings_reconcile(500)` every 2 h | migration `99991796755517` sets the schedule |
| S6 | Safety-gate mirror | BEFORE trigger `trg_search_documents_safety_gated` on `search_documents` | — |
| S7 | AutoRAG (`queerguide` instance) | read-only from the `assistant` Worker; **no code in the repo feeds it** — its data source is configured in the Cloudflare dashboard and is not auditable from here | `workers/assistant/src/tools.ts:189` |
| S8 | Unused webhook | `ingest` `POST /webhook` exists, nothing calls it (zero DB triggers reach `net.http_request`) | `workers/ingest/src/index.ts:204` |

There is **no dual-write** (no code writes both a row and an index entry) and
**no webhook-based sync** in use. Two logical replication slots exist, both
Supabase Realtime (`wal2json` and `pgoutput`), active, 140 kB retained;
`wal_level = logical`, `max_slot_wal_keep_size = 3072` MB.

### Trigger scoping (S1), and how often each fires

`pg_trigger` for UPDATE-firing search triggers, with 18.8-day update counts:

| Table | Trigger | Scoped how | Updates (18.8 d) | ≈ per day |
|---|---|---|---:|---:|
| marketplace_listings | `_upd` | `UPDATE OF` + value `WHEN` | 2,517,915 | 134,000 |
| events | `_upd` | `UPDATE OF` + value `WHEN` | 944,486 | 50,200 |
| **news_articles** | `trg_search_documents_news` | **none** | 337,884 | **18,000** |
| **venues** | `trg_search_documents_venue` | **none** | 189,238 | **10,100** |
| geo_places (4 triggers) | `WHEN place_type=…` only | type filter, not a value test | 140,485 | 7,500 |
| content_embeddings | `trg_search_documents_embedding` | `UPDATE OF` only | 118,627 | 6,300 |
| **personalities** | `trg_search_documents_personality` | **none** | 41,742 | **2,200** |
| unified_tags | `UPDATE OF` only | column list | 39,755 | 2,100 |
| organizations | `_upd` | `UPDATE OF` + value `WHEN` | 30,002 | 1,600 |
| milestones, hotels, festivals, villages, guides, groups | mostly none | — | < 5,000 each | small |

`search_reindex_queue` received 1,200,479 rows in the window (≈ 64,000/day,
pre-fix-weighted). A 13.5-minute sample this morning (08:05–08:18 UTC) took
150 rows, of which news updates (95) were the largest single source.

### How many of those firings change something search reads

`content_revisions` records an UPDATE only when a non-ignored column changed,
so its count against `n_tup_upd` separates no-op writes from real ones. Index
columns were taken from each `search_documents_index_*` body (word match, so an
over-approximation), plus `safety_gated`.

| Table | Updates/day | Revisions/day (3-day avg) | Of those, touching an indexed column (last 20k) | ≈ reindexes that change the document |
|---|---:|---:|---:|---:|
| news_articles | ~18,000 | 4,864 | 95 % | **~26 %** |
| venues | ~10,100 | 3,621 | 44 % | **~16 %** |
| personalities | ~2,200 | 2,054 | 73 % | **~68 %** |

The two numerators come from different windows (18.8-day stats vs 3-day
revisions), so treat these as estimates. `news_articles` lists `views_count`
in its `content_versioned_tables.ignore_columns`, which suggests view counters
are written to the row; with an unscoped trigger each such write reindexes.

## 4. Pain points

1. **The instance is CPU-starved, and the load is query execution, not
   connections.** Means of 100 ms – 1.8 s on simple public reads; the
   `99991796755517` header records PostgREST hitting its 8 s timeout in
   bursts. 51 of 160 connections in use.
2. **The largest background cost is the in-database search drain**, still
   ~2.3 h of DB time per day after the 2026-12-07 fix (~340 ms per row: the
   last run took 3.76 s for 11 rows).
3. **Three search triggers are unscoped** (news, venues, personalities): an
   estimated three quarters of news and five sixths of venue reindexes change
   nothing in the search document. The value-scoped pattern is already proven
   on organizations (`99991791966722`) and events/marketplace.
4. **`search_documents` / `search_embeddings` churn not fully attributed:**
   581k deletes / 597k inserts on `search_documents` and 561k / 565k on
   `search_embeddings` in the window. Most predates the 12-07 fix; whether
   rows still flap in and out of eligibility (each flap re-inserts a 1024-d
   vector into the HNSW index) is open.
5. **Embedding sync is cron polling** (S3+S5): `get_stale_embeddings` 4.35 s
   mean, upserts 1.18 s mean, reconcile now ~600 s/day. Combined ≈ 30 min/day
   of DB time pre-fix, less now.
6. **Hot public reads that rarely change are re-executed per visitor**:
   `personality_public_editorial` (43k calls/day), map pins, `kink_filter_terms_list`
   (VOLATILE, so nothing above it may cache it), sitemaps at 1.78 s per page.
7. **AutoRAG's corpus source is outside the repo**, so its freshness and its
   data residency cannot be checked from code.
