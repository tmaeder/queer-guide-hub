# Continuous festival programme maintenance

Requested by user: keep all supplied festival sites and the full QueerScope membership under recurring checks inside queer.guide; import full programmes and individual screening occurrences.

Reuse the existing native `festival-programme-scan` automation, staging, validation and review pipeline. Keep 52 requested festival profiles enrolled between editions, using their latest published edition when the next one has no dates. Preserve explicit retirement evidence. Root availability/hash checks continue for festivals without an edition. Recheck the QueerScope directory weekly and retain newly discovered membership links in its durable result.

Extend the source reader with reviewed organiser markup, lila's public programme API and bounded PDF text extraction. Persist long-document continuation, reject stale years, retain individual repeat showtimes and local DST, preserve the server-selected edition through canonical commits. Do not claim completeness when a crawl caps, OCR is required, extraction fails or published counts have not been reconciled. Text extraction stays under the existing editorial review gate. No chat automation remains.

Validation: parser and safety tests, Deno type checks, production-schema migration rollback test, twice-applied representative import rollback, all batch parent/date checks and anonymous public read verification. Deployment uses committed migration and source function, with a live native scan smoke check.
