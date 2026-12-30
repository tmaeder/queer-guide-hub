# Reuse milestone date formatters

History timeline rows, milestone cards, and detail pages all call
`formatMilestoneDate`. It constructed an `Intl.DateTimeFormat` for every day or
month label, including each endpoint in a range. The helper now shares up to 32
formatters, keyed by locale and precision, with least-recently-used eviction.

UTC formatting, localized labels, year-only output, invalid-date fallback,
range collapsing, and invalid-locale errors are preserved. Failed constructions
are not cached and do not evict a valid formatter. Year-only and invalid dates
still bypass the formatter entirely.

## Measurement

A Node 24 fixture compared saved pre-change source with the updated helper over
500 rows / 1,000 range endpoints, alternating day/month precision and English,
German, and French. It checked identical output, warmed both implementations
twice, then alternated their order over nine samples.

| Formatting 500 rows |   Before |   After |
| ------------------- | -------: | ------: |
| Median              | 44.12 ms | 1.28 ms |

This is a 34.5× improvement in this formatting workload, not a page-load metric.
After warming, these six locale/precision combinations reuse their formatters.
The maximum retained cache size remains 32 regardless of locale churn.

## Verification

- 30 tests across existing milestone formatting, milestone row rendering, and
  new cache lifecycle tests passed. Coverage includes locale/precision isolation,
  reuse across range endpoints, eviction, recency, and failed constructions.
- Incremental application typecheck: zero errors; targeted ESLint passed.
- Production build and bundle gate passed. Initial closure remains 35 chunks /
  1603 KB raw / 489 KB gzip (628 JavaScript chunks total).

Benchmark source, samples, validation logs, and the unfinished-work hash snapshot
are retained outside the repository in
`/Users/tobiasmaeder/queer-guide-archive/2026-11-29-cleanup/milestone-date-cache/`.
