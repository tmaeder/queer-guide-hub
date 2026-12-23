# Location data quality

Baseline on 2026-12-21 from main at `49d2767bc` and read-only production checks.

| Data | Existing schema |
| --- | --- |
| Venues | `venues.address`, `address_normalized`, `address_extra`, `latitude`, `longitude`, free-text `city` and `country`, `city_id`, `country_id`, `website`, `booking_url`, `review_status`, `safety_gated` |
| Events | `events.start_date`, `end_date`, `timezone`, `status`, `review_status`, `location_kind`, `address`, `latitude`, `longitude`, free-text `city` and `country`, `city_id`, `country_id`, `website`, `ticket_url`, `venue_id`, `organizer_id`, `safety_gated` |
| Organizations | `organizations.address`, `latitude`, `longitude`, `city_id`, `country_id`, `website`, `website_domain`, `primary_venue_id`, `safety_gated` |
| Brands | `marketplace_brands.website`, `sample_url`, `organization_id`. Location can follow the linked organization. |
| Geography | `cities` already owns UUID city IDs, country, centroid, population and timezone. Extend the existing geography model with GeoNames identity and aliases. |

Cloudflare ingest/extract Workers and source jobs feed staged content. Supabase `pipeline-commit` reads `ingestion_staging` and inserts or upserts target records. Source-specific imports also live under `scripts/data-quality`. Validate location and links in the normal write paths as well as staging.

Location triggers enqueue `entity_location_jobs`. The `entity_location_completion` pg_cron job dispatches `complete-entity-location` every 30 seconds, and current migrations also wake it on writes. The hourly `geo_address_enqueue_backlog` feeds it. Older venue forward/reverse jobs and event geo fill also run. The queue uses `status`, `attempts`, `priority`, `next_attempt_at`, `updated_at` and a location fingerprint. Claim skips `error` at four attempts. `no_match` already exists. There is no `geocoder_status` column on the content tables.

Production snapshot had 9,755 pending jobs (7,681 venues, 1,849 organizations, 225 events). Claims were scheduled and cron dispatch was succeeding. Of 665 errors in a subsequent snapshot, 629 were provider errors. Self-hosted Photon's breaker was open with last success on December 19. In 24 hours completion had 100 requests against self-hosted Photon and 836 against the public demo. Owner requested retirement of self-hosted Photon after the baseline. Pause bulk requests during cutover and preserve pending jobs. The [Photon demo policy](https://github.com/komoot/photon#demo-server) limits demo use to very occasional searches.

The repo includes admin review cases, `admin_review_research_jobs`, and `review-research`, as well as generic CMS exports. The two named CSV exports from the audit are not checked in or identified by those names in main. Trace the case projections and export consumers before certifying that every location queue excludes past events.

## Delivery order

1. Switch bulk traffic to an approved private provider, distinguish provider failure from a search with no match, and report job health with aggregate counts. Preview backfill IDs and counts before explicit apply.
2. Reuse the event lifecycle state machine and reconcile the existing `event_auto_archive` job with the scheduled Worker. Share the past-event predicate across review and exports. Report event IDs before archiving.
3. Preserve existing event ticket and relationship fields. Map provenance to source links, clean tracking, and test ticket domains and chain root URLs. Store checker results for admin review.
4. Preview candidate organizer or series conversions from streetless venue rows. Preserve references and retire old listings through review.
5. Extend canonical city identity, seed GeoNames, preview matches before applying, and switch the editor field to a city combobox.
6. Validate encoding, QA names, duplicates and relevance at staging and save. Preview existing violations before applying corrections or quarantine.
7. Enforce city-only gated location at the database boundary and check public serializers and exports. Report existing violations using IDs and field names only.
8. Write evidence-backed enrichment suggestions for admin review. Use same-domain, robots-aware fetches with a fixed request budget and stop at access blocks.

## Nominatim evaluation

- Public Nominatim permits only tightly limited bulk use and discourages larger or recurring batches. The policy caps regular or day-long scripts at four requests per minute. Production already encountered HTTP 403 from that endpoint. At four requests per minute, 9,755 lookups would require almost 41 hours before retries, and throttling alone would not make this bulk use acceptable. [OSMF policy](https://operations.osmfoundation.org/policies/nominatim/)
- Private Nominatim supports forward and reverse geocoding with OSM data. The current full-planet installation guide recommends at least 128 GB RAM for import and at least 1 TB disk, well beyond the old Photon host documented in this repo. Regional extracts lower that requirement but leave gaps in this global backlog. [Nominatim installation guide](https://nominatim.org/release-docs/latest/admin/Installation/)
- Managed Nominatim-compatible geocoding avoids rebuilding the index. LocationIQ supports batch workloads within per-plan limits and distinguishes permanent storage of outputs from caching full request/response pairs. Confirm plan quotas, attribution and public redistribution rights for this map and its exports before enabling writes. Use public, non-gated test fixtures to measure street/city correctness before opening the backlog. [LocationIQ search](https://docs.locationiq.com/docs/search-forward-geocoding) · [Batch policy](https://help.locationiq.com/support/solutions/articles/36000216034-is-batch-geocoding-supported-) · [Terms](https://www.locationiq.org/tos)

## Key-free batch replacement

Use official [Overture Addresses](https://docs.overturemaps.org/guides/addresses/)
releases through the isolated `scripts/data-quality/open-geocoding` Node runner.
Scheduled GitHub Actions uses existing database credentials, with no geocoder
subscription. Approved venues precede upcoming events. Exact numbered addresses
need matching postcode or verified nearby city; ambiguous points and unknown
licenses remain held. Source and city-context fingerprints protect fill-only
writes, and current safety policy is checked inside the locked transaction.
Dataset, license, release and attribution remain in location audit provenance.
Same-release unresolved decisions settle in batches and reopen when source or
city context changes. Photon remains retired; public Nominatim stays unused.
