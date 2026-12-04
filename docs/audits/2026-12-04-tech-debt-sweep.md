# Tech-debt sweep — 2026-12-04

Scheduled, autonomous cleanup run, a follow-up to
`2026-11-27-tech-debt-sweep.md`. Same rule as that run: delete only what is
proven dead, and report anything that cannot be undone (production DDL) or
that changes behaviour instead of doing it. Every figure below was measured
in this run.

## Changed

| Change | Evidence |
|---|---|
| `scripts/sitemap-freshness.mjs`: the `/sitemap-landmarks.xml` floor goes from 1 to 0 | The `Sitemap Freshness` workflow has failed every day since 2026-11-28 (7/7), and its only failure is `sitemap-landmarks.xml: 0 entries (expected ≥ 1)`. In prod there are 6 landmark rows. 5 are `needs_review`. The 6th, `the-singing-fountain`, has no description and no coordinates, so the minimum-content filter that #6174 added to `functions/sitemap-landmarks.xml.ts` correctly leaves it out. That makes 0 the true count. The file has also been out of the sitemap index since 2026-11-22, and `e2e/seo-crawler-contract.spec.ts:84` asserts that. With the fix, `node scripts/sitemap-freshness.mjs` passes against prod for all 21 sitemaps. |

Nothing else changed: no other deletion could be proven safe.

## Code and dependencies: knip on every installed workspace

Unlike the last run, this run installed every sub-workspace: root, all 13
`workers/*` packages, `scraper` and `extension`. `mobile` was not installed.

- Root: 1 unused file and 3 unused dependencies were reported. All are the
  false positives documented on 11-27 (`profession-keywords.d.ts`, `jpeg-js`,
  `pngjs`, `@types/pngjs`). The 5 unlisted entries are `miniflare` in test
  scripts and `@atproto/lexicon`. The unlisted binaries are `supabase` and
  `swift`, which run through npx or a system tool. **0 unused files in
  `src/`.**
- Workers, scraper and extension: **0 unused files** and **0 unused
  dependencies**. One file was reported, `workers/search-proxy/tests/__stubs__/toucan-js.ts`,
  but `vitest.config.ts` uses it as a resolve alias.
- Unused exports: 36 were reported in the root and about 25 across the
  workers and scraper. Each one was checked. Every symbol is used inside its
  own module (dropping the `export` keyword would be churn, not dead-code
  removal), or it is a documented mirror (`_shared/social.ts`), or it is
  called from a workflow (`cleanupRecordedTripAccounts`). The one exception
  is `PATTERN_PHRASES` (see below).

## GitHub Actions

49 workflows. Results of the last 100 scheduled runs:

- `Sitemap Freshness`: fixed above.
- `E2E Nightly`, `Pipeline Health Check`, `Data Quality Gates` (1/2),
  `Trust & Safety Gates` (1/2): these monitors report production state. They
  are not broken steps, and removing them would hide what they surface.
  **Not removed.**
- Push runs marked `cancelled` come from concurrency groups superseding older
  runs. They are not failures.

## Database: nothing dropped

The assumption is unchanged from 11-27: dropping production tables through an
auto-applied migration cannot be undone and is visible outside the repo, so
the safe default is to report the candidates. The candidate list
(`security_monitoring`, `suspicious_activities`, `role_audit_logs`,
`user_sessions`, `push_notification_logs`, `profiles_audit_log`,
`scraper_stays`) still stands. The first six are referenced by the GDPR erase
function, so dropping them needs its own reviewed PR.

## Found, deliberately not changed (still open from 11-27)

- `PATTERN_PHRASES` in `supabase/functions/_shared/news-quality/junk-phrases.ts`
  is still never applied. Deciding whether to wire it in or delete it is a
  product decision, because wiring it in changes published news text.

## Not covered

- The `mobile` workspace (Expo) was not installed.
- The `scripts/` operator scripts are knip entry points. Many are one-shot
  data repairs, and they are kept as a historical record.
