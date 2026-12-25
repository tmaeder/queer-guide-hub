# Claim outreach: send to high-quality listings first

Approved 2026-12-25.

## Problem

`/admin/ownership` → Outreach lists 5,969 candidates in creation order. Nothing tells the
admin which listings are worth an email, and each listing gets one email ever, so a weak
first batch wastes the only chance. One outreach email has been sent so far.

## Definition of "high quality" (measured 2026-12-25)

| Type | Rule | Count |
|---|---|---|
| Venue | `quality_score >= 80`, `seo_indexable`, `url_status` not `broken` | 361 |
| Organization | `completeness_score >= 85` and trust `auto` (email domain = website domain, root website) | 444 |
| Hotel | not tiered yet (1 candidate) | 0 |

`completeness_score` alone does not separate organizations (median 85, 1,398 of 1,403 are
≥ 60), which is why the email/website match is part of the org rule.

## Changes

1. Migration
   - `listing_claim_outreach_pool_cache` gains `tier` (`high` | `normal`) and `quality` (int),
     filled by `refresh_listing_claim_outreach_pool()`.
   - `listing_claim_outreach_candidates` gains `p_tier`; order is tier, quality desc, trust.
   - `listing_claim_outreach_state` returns `high_rows` (high-tier candidates left).
   - `run_listing_claim_outreach_auto` sends only `high` (it is still off).
2. Panel (`ClaimOutreachPanel.tsx`): Quality filter defaulting to High, tier badge and score
   per row, "High-quality listings left" in the header.
3. Tests: migration guard + panel default filter.

## Not done

Per-row signals (page views, last verified). Add if high-tier batches still do not claim.
