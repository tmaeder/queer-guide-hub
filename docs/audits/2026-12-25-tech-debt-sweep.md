# Tech-debt sweep — 2026-12-25

Scheduled, autonomous cleanup run, following `2026-12-11-tech-debt-sweep.md` and
#6873. Rule: delete only what is proven dead, and report what cannot be undone or
what changes behaviour. All workspaces were installed except
`workers/event-lifecycle`, which has no lockfile.

## Changed

| Change | Evidence |
|---|---|
| `db-snapshot.yml` pinned to `ubuntu-24.04` | The nightly snapshot failed every night from 2026-12-16 to 12-25 (10 runs). `ubuntu-latest` moved to 26.04, which has no `/usr/lib/postgresql/16`, so the fixture test died on `initdb ENOENT` before the dump. PR e2e and a11y jobs restore that snapshot and have had no new nightly one since. `ci.yml` already pins its PG16 job for this reason. |
| `scripts/ci/db-snapshot.sh`: `ANALYZE` after loading rows; a failed load names its step and prints the server log | Rebuilding the snapshot in this PR showed a second fault that the stale snapshot had hidden: refreshing `api_private.catalogue_tag_terms` (added after 12-15) without statistics used 15 GB and Postgres was OOM-killed. Reproduced locally: over 1.8 GB and unfinished at 25 s without statistics, 0.5 s with them. |
| `db-snapshot.sh`: seed the city directory after loading; `e2e-pr.yml` limit 45 to 60 min | On a fresh snapshot `/cities` was empty: it reads `api_private.cities_directory_members` (added after 12-15), which triggers maintain and the snapshot does not copy. The limit covers PRs that rebuild the snapshot, which spend about 13 extra minutes on the dump. |
| `e2e/topic-media.spec.ts` clears `image_url` in the response | Editors gave `science`, `punk`, `disability-rights` and `climate-justice-queer-resilience` their own photos on 12-24/25, which correctly replace the bundled media the spec pins. It now tests the fallback regardless of curation (20/20 against production). |
| Dropped 6 tables: `trip_collections`, `trip_collection_items`, `itinerary_draft_cache`, `ntfy_subscriptions`, `group_comment_likes`, `content_threads` (`*_drop_unreferenced_empty_tables.sql`) | 0 rows, 0 recorded inserts, no reference in code, functions, views, crons, automations, triggers or publications. The migration skips any table that has gained rows or a dependency. Also removed from `types.ts`. |
| Deleted `complete-entity-location/official-address.ts` and its test | #7025 deliberately removed its only caller. `scripts/data-quality/website-enrichment/extract.mjs` is the replacement flow. |
| Deleted type `AssistanceMode` (`contact-center-assist/policy.ts`) | No reference anywhere, including its own file. |
| `knip.jsonc`: 4 known false positives recorded with reasons | `@cloudflare/realtimekit` (imported by `realtimekit-ui`'s type files, which do not declare it), mobile `deepmerge` (vendored security override), `profession-keywords.d.ts`, the `toucan-js` test stub. knip now reports 0 unused files and 0 unused dependencies. |

## Checked and kept

- **Unused exports (59) and types (29).** Each is used in its own file, called
  from a workflow, or a mirrored copy. Exceptions are `PATTERN_PHRASES`
  (applying it changes published news text: a product decision),
  `ASSOCIATION_LEGAL_NAME` (a documented constant) and the scraper connector
  interfaces described in `scraper/docs`.
- **Scripts without a caller.** One-shot operator tools and CI helpers imported
  by other scripts. Kept, as in earlier sweeps.
- **Edge functions without a repo or database caller:** `source-airbnb`,
  `source-misterbnb`, `source-email-ingestions`, `city-ingestion-pilot`,
  `photon-golden`, `venue-photo-foursquare` (a deliberate "retired" response).
  They can be invoked by hand, and deleting the source would leave the deployed
  copy running, so this needs an owner decision.
- **`cultural_link_proposals` and `dedup_decisions_feedback`.** Empty and
  unreferenced by code, but the first belongs to a recent feature and the second
  feeds the `dedup_precision` view.

## Needs a decision

- **`source-queer-connect`** is deployed but has no source in the repo and no
  caller in automations, crons or workflow definitions.
- **Backup tables with data, about 14 MB, never read since the last restart:**
  `unified_tag_assignments_backup_20260916`, `news_tag_cleanup_backup_20260619`,
  `news_tags_cleanup_backup_20260618`, `tag_alias_autotag_backup_20260910`,
  `tag_sensitivity_cleanup_backup_20260618`, `news_tag_vocab_dump_audit_20261007`,
  `needs_attention_hidden_20260716`, `person_gate_demoted_20260721`,
  `venue_dup_chain_fix_backup`. They are the only undo for past repairs, so they
  were not dropped.

## Failing workflows left in place

They fail for a real reason; removing them would hide it.

- `indexnow-submit`: the last 30 runs failed. The `INDEXNOW_KEY` secret is empty.
- `mobile-packs`: R2 upload gets 403; the Cloudflare token cannot write to
  bucket `queer-guide-packs`.
- `lighthouse` (mobile): blocking time and script size are over budget.
- `mobile-e2e`: the Maestro search flow does not find the search field.
- `pipeline-health`, `sitemap-freshness`, `e2e-nightly`: production monitors.
  On 12-25 pipeline-health reported, among others, no `search_queries` rows in
  24 h and the embedding drain silent for 74 min with 78,691 rows queued.
