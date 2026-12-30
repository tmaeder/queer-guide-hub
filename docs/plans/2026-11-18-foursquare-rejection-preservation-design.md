# Preserve Foursquare review rejections

Approved by the user on 18 November 2026 through the review-queue question for `foursquare-rejection-preservation-design-v669.json`.

The Foursquare source passes `rejected` in the staging writer's terminal refresh policy for both API and OS ingestion. A changed normalized capture can therefore reopen a rejected record. The editorial gate then replaces its review note. One actual operator rejection, 2Bears Tavern Uptown, reappeared with its source and proposal identical to the rejected snapshot. Its original decision has been restored separately with an audit.

Both Foursquare callers will use a shared policy containing only `committed`, `inserted` and `updated`. The source may refresh captures for a rejected row, but the rejection, reviewer and review note must remain. An explicit admin Reopen remains available. Changed committed records must still return to the commit pipeline.

The alternative is changing the generic staging writer to protect review decisions across all providers. That has wider consequences and is outside this narrow fix. The generic writer, discovery filters, editorial corroboration, authentication, budgets and canonical publication remain unchanged.

Add stateful offline tests using the real staging writer and the same policy as the Foursquare callers. Exercise changed search metadata followed by a second capture, preservation of rejected review fields, and continued reopening of changed committed records. Run the existing category and budget regressions as well.

Before deployment, read the current production package and apply the minimal policy delta to it. Preserve the already deployed category fix and every unrelated production guard. Type-check and test that exact package, then compare the deployed contents and verify that unauthenticated requests remain denied. Do not make paid provider requests. Retain a production backup for rollback.
