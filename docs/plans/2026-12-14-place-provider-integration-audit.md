# Place provider integration audit — 14 December 2026

## Findings

Use Foursquare Open Source Places for bulk refresh, TomTom for geographically constrained corroboration, and Google Places for optional live lookup. Feed verified website URLs into the existing contact crawler. New venue discovery needs independent LGBTQ evidence; matching an existing venue needs branch-level identity evidence.

Production currently has 102,931 approved, unmerged venues. Of these, 86,591 lack websites, 87,338 lack phones, and 95,896 lack hours. These counts measure missing fields, not provider coverage or permission to fill them automatically.

| Provider | Observed production state | Integration improvement |
| --- | --- | --- |
| Foursquare | API key configured. API uses current host/version and shared budget. December budget: 200 calls used; 450 usable ceiling after safety margin. Open data snapshot last succeeded 1 October; delta/categories last succeeded 23 October, using 15 October release. | Automate fresh open data delivery and cursor-based delta application. Spend limited API calls on exact known venues with missing fields. Reuse existing strict contact matching. |
| TomTom | API key configured. Daily venue DAG includes source. Registry lists six European cities, but adapter uses request cities or New York; it does not read registry city configuration. Staged refresh is insert-and-skip, so existing source identities do not receive changed payloads. | Pass explicit city coordinates, country and radius into source jobs. Use provider ID first, then name/address/coordinates to corroborate a branch. Add changed-payload refresh for known identities while retaining rejection/archive decisions. |
| Google Places | No `GOOGLE_PLACES_API_KEY` secret. Registry disabled and points to obsolete `import-google-places-venues`; venue/hotel DAG nodes remain enabled. Current source and admin preview use legacy endpoints. | Reconcile registry and node readiness. Before activation, migrate to Places API (New), request minimal fields and apply budgets. Persist exempt place IDs; retrieve other Google content for attributed live display under applicable terms. |

Foursquare's current Pro allowance is 500 calls/month; this project reserves 50 as safety margin. Open data supports contact fields, category hierarchies, closure flags and add/update/remove/merge deltas under Apache 2.0. [API pricing/version changes](https://docs.foursquare.com/developer/reference/upcoming-changes), [open data schema](https://docs.foursquare.com/data-products/docs/places-os-data-schema).

Google's New API requires field masks. Its content storage restrictions mean bulk canonical enrichment cannot simply copy Google responses into the venue catalogue; place IDs have an explicit storage exception. [Migration guide](https://developers.google.com/maps/documentation/places/web-service/legacy/migrate-overview), [content policies](https://developers.google.com/maps/documentation/places/web-service/policies).

## Shared flow

1. Resolve known provider IDs from `venue_sources`, dedicated ID columns and `platform_ids`. Keep redirects from provider merge deltas.
2. For unresolved identities, search within the known city/country and verify name, distance and street address. Shared chain domain alone cannot identify a branch. Existing `enrich-venue/contact-evidence.ts` already rejects ambiguous results and enforces tight location/address agreement.
3. Separate discovery from enrichment. New candidates require LGBTQ evidence from provider attributes or independently captured venue sources. Search text, rank, bare "friendly", "pride" and "rainbow" branding do not establish relevance.
4. Select approved canonical venues missing specific fields or due for refresh. Reserve calls before requesting data; distinguish unavailable, empty, unchanged and corroborated outcomes.
5. Write permitted factual proposals through existing field provenance, conflict and review machinery. Preserve owner/manual values and archive decisions. Reuse the existing `venue-contact-enrich` website crawl once a website is corroborated.
6. Report real per-source writes, unresolved matches, suppressed discoveries, remaining API budget and last successful data release. Missing credentials should appear as skipped/blocked readiness, rather than a completed source with zero output.

The generic `enrich-venue` admin preview searches each provider by name and takes its first result; it should not be scheduled unchanged. Its merge implementation also does not implement its stated provider priority. The automated `pipeline-enrich-venue` produces AI descriptions/tags, rather than structured external provider enrichment.

TomTom supports `idxSet=POI`, geographic constraints and fuzzy-level controls. Those improve candidate selection but do not establish LGBTQ relevance. [Search parameters](https://docs.tomtom.com/search-api/documentation/search-service/fuzzy-search).

## Recommended implementation order

1. Schedule exact-identity Foursquare open data enrichment and resume current deltas; add stale-release monitoring.
2. Connect a bounded factual enrichment worker to existing provenance/review writes and website contact crawl. Pilot on one city and a small field set.
3. Supply TomTom's registry geography to jobs, add provider-ID refresh and equivalent budgets/cooldowns. Check rejected records remain rejected across replay.
4. Migrate/reconcile Google integration before configuring a key. Use it for attributed live lookup, with separately governed storage behavior.
5. Investigate current venue DAG commit failure: latest 14 December run failed at `pipeline-commit` with "Internal server error" after Foursquare/TomTom source stages completed. Source success alone is not end-to-end import success.

Recent TomTom imports also contain other bare "friendly" matches. Their names alone do not justify blanket deletion; audit source evidence before accepting or archiving additional records.

## Repair shipped during audit

Archived 15 Friendly Grocer supermarkets and three The Friendly Thai restaurants, rejected their 18 staging records, superseded open duplicate reviews and deactivated associated review cases. The 18 venues account for 108 historical duplicate pairs. Previous venue values remain in `admin_review_repairs`; cleanup is rerunnable in `supabase/ops/friendly-venue-cleanup-20261214.sql`.

Deployed `source-tomtom` version 1983 with the discovery evidence filter. Approved known provider identities remain eligible for enrichment; archived records cannot use that exemption. Six focused regression tests pass and the entrypoint typechecks. Live replay of "LGBTQ friendly" rejected all 15 Sydney grocery matches and all three Toronto restaurant matches, with no staging writes.

Readiness, counters and coverage were checked directly against production; only secret presence was inspected, not secret values. Changes to the other integrations above remain recommendations.
