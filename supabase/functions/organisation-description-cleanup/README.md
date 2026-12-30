# Venue and organisation description cleanup

Internal/admin POST endpoint, authenticated in the handler. The gateway's JWT
check is disabled to permit Vault's internal secret. Anonymous POSTs return 401.

All canonical nonarchived venue descriptions and organisation descriptions,
editorial_long and editorial_hook fields are queued. The latter two are currently
empty in production but are covered for future edits. All source writers feed
private jobs via triggers; deletion, merging, archiving and clearing remove jobs.

The pending stage removes markup, escaped whitespace, known standalone controls,
exact duplicated paragraphs and exact Pride Places/Out x Out importer boilerplate.
Only known simple categories become singular nouns; unfamiliar classifications
are retained verbatim. Adjacent identical location components are collapsed.
Formatting never asserts ownership, identity, safety or accessibility.
Policy 2026.11.27.5 also changes the observed generic locative phrases “in the
heart of” and “nestled in” into neutral wording, protecting proper names.
Model output passes the same normalization before independent verification.
Policy 2026.11.27.6 additionally rejects residual generic promotional phrases
outside the actual venue/organisation name. Routing and output validation both
mask literal proper names when testing promotional language.

Foreign language signals, source language metadata, verbosity and observed hype
route to editorial work. Language heuristics identify candidates, not proof of
language or factual correctness. In policy 2026.11.27.4, non-Latin proper names
are assessed by the independent English-prose verifier rather than vetoed by
the routing heuristic. Editors receive explicit protected numeric/contact
tokens and instructions to retain numbered lists, source time formats and
spelled-out ordinals. Editorial edits require numeric/contact checks
and a separate strong-model check for supported claims, English and preservation
of services, practical details, negative accessibility statements, qualifications
and limitations. Existing unsupported source claims are not independently fact
checked by this task. Uncertain transformations are held in public.review_queue
as description_cleanup_review and appear through the existing general inbox.

POST {"dry_run":true,"batch_size":100} previews pending source changes without
claiming jobs or model calls. stage=editorial previews editorial candidates, still
without invoking a model. Normal formatting batches claim at most 100; editorial
batches claim at most twenty, making at most one new edit/verification pair.
Exact verified name/field/source/policy copies can reuse edits across venue and
organisation records. Five-patch transactions back up originals and compare
source snapshots and unique worker leases. Expired leases can be reclaimed after
five minutes. Budget/yield deferrals preserve retries; three provider failures
route to review. The caller budget is 1,000 model-call units daily, two per edit.

The admin automation registry controls organisation_description_pending (every
minute) and organisation_description_editorial (every two minutes), including
kill switches and run tracking. Existing translation invalidation triggers clear
stale translations after base-description edits. Original language-specific
translations are otherwise preserved; no new translations are published here.

## Verification and rollback

Run the organisationDescriptionCleanup, eventDescriptionCleanup and
newsTextCleanup Vitest suites. supabase/tests/organisation_description_cleanup.sql
checks backup atomicity, source and lease protection, reimport enqueueing,
retry/budget behavior, review visibility, cache isolation and service permissions
in a rollback-only transaction with seeded venue and organisation records.

Inspect api_private.organisation_description_jobs grouped by entity_table/state;
backups and verified edits are service-only. To roll back, disable both admin
automations and unschedule their cron jobs first. Restore a chosen backup only
when the current field and (for venues) content_language still equal its cleaned
snapshot, preserving later editor changes. Restore original.description into the
record's source_field and original.content_language for venues. Existing content
revision history and translation invalidation continue to apply. Restored prose
requeues if workers are later re-enabled.
