# Production index cleanup — 25 October 2026

Follow-up: the nine foreign-key warnings noted below have now been fixed; the subsequent production E2E rerun passed 14/14. See the [foreign-key coverage audit](2026-10-25-foreign-key-coverage.md).

Applied to https://queer.guide and Supabase project `xqeacpakadqfxjxjcewc`.

- Removed 13 structurally redundant indexes concurrently, reclaiming 8,806,400 bytes. Every replacement remains valid; foreign-key coverage did not regress.
- Fixed news count timeouts found by production E2E. The news visibility policy now evaluates the stable role lookup once per statement. Guest, member, editor, moderator and admin row sets match the original access rules.
- Final production E2E: **14/14 passed**, seven real journeys on desktop and mobile, no retries. No observed unhandled JavaScript errors or first-party API 5xx responses.
- Production SQL regression checks passed for index replacements, news visibility, and the existing security-definer RPC isolation contract. Security advisors report **zero findings**.

## Informational notices retained

The latest advisor snapshot contains **604 unused-index INFO notices**: 447 indexes protect foreign keys, 80 support filtered workloads, 4 support specialized search, 33 support unexercised features, and 40 have no proven replacement. No further structurally equivalent unused candidates were found. Removing these solely because their recorded scan count is zero would risk application performance.

Nine retained indexes acquired real workload scans during verification, reducing the unused count from 613 after the cleanup to 604. Scan counters were not reset or artificially exercised to clear notices.

Nine uncovered foreign keys on new email/transit tables were present before this consolidation and remain outside this index-removal change. The detailed report lists them explicitly.

## Review and rollback

- [Detailed audit and retained-index inventory](2026-10-25-unused-index-cleanup.json)
- [Index migration](../../supabase/migrations/20261025175845_consolidate_verified_unused_indexes.sql)
- [News policy migration](../../supabase/migrations/20261025182044_cache_news_visibility_role_check.sql)
- [Restore removed indexes](../../scripts/rollback/20261023_consolidate_verified_unused_indexes.sql)
- [Restore prior news policy](../../scripts/rollback/20261025_cache_news_visibility_role_check.sql)
- [Production E2E source](../../e2e/index-maintenance-production.spec.ts)

The final browser run took 6.3 minutes with one worker to reduce local resource pressure. Earlier diagnostics caught the news timeout and a local ENOSPC browser-artifact failure; both are recorded in the detailed audit. Browser checks used real production data without mocks or user-data writes. Authenticated write flows were not exercised in the browser; SQL tests separately verified authorization contracts.
