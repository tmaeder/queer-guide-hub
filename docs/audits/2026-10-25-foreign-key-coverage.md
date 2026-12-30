# Remaining foreign-key coverage — 25 October 2026

Completed on production: https://queer.guide, Supabase project `xqeacpakadqfxjxjcewc`.

- All **9 unindexed foreign-key warnings cleared**. Final security advisor findings: **0**.
- Added nine non-unique B-tree indexes concurrently in 6.4 seconds, allowing app writes during the builds. Added storage: 172,032 bytes (168 KiB).
- Verified all indexes are valid, ready and nonpartial, with the foreign-key column at the leading position. Nine EXPLAIN checks confirm planner availability.
- Compared the affected tables against the pre-change snapshot: permissions, RLS policies and foreign-key definitions are unchanged. No application data was modified.
- Reran production E2E after the migration: **14/14 passed**, seven real journeys each on desktop and mobile, with no retries. No observed unhandled JavaScript errors or first-party API 5xx responses.

The browser journeys cover venues, glossary search, marketplace search, global search, country/city geography, news/article navigation, and signed-out admin access. They use real production data without mocks or user-data writes. Authenticated email/admin write flows were not exercised in the browser; SQL checks separately verify index coverage and unchanged access rules.

## Changes

| Table | Indexed foreign-key columns |
| --- | --- |
| `city_transit_service` | `feed_key` |
| `email_campaigns` | `created_by`, `template_key` |
| `email_experiments` | `audience_id` |
| `email_segment_versions` | `created_by` |
| `email_segments` | `created_by`, `updated_by` |
| `email_subscription_tokens` | `confirmation_outbox_id`, `requested_user_id` |

The migration was recorded as `20261025200145_cover_remaining_email_transit_foreign_keys` after the concurrent builds. Its guarded, idempotent SQL verifies the exact existing index definitions before recording the deployment.

The remaining **606 unused-index INFO notices** include these new FK indexes until real workloads use them. Their counters were not artificially increased; these indexes intentionally protect FK lookups and cascading operations. See the [Supabase foreign-key advisor guidance](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys).

## Review and rollback

- [Detailed audit](2026-10-25-foreign-key-coverage.json)
- [Migration](../../supabase/migrations/20261025200145_cover_remaining_email_transit_foreign_keys.sql)
- [Concurrent production build script](../../scripts/20261025_build_remaining_foreign_key_indexes.sql)
- [SQL regression checks](../../supabase/tests/remaining_foreign_key_indexes.sql)
- [Rollback script](../../scripts/rollback/20261025_remaining_foreign_key_indexes.sql) — drops only these nine added indexes, concurrently.
- [Production E2E results](../../outputs/foreign-key-coverage-2026-10-25/results.json)
