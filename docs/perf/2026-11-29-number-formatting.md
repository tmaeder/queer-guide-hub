# Reuse number formatters in repeated displays

Measured on 2026-11-29 using Node 24.20.0. Population labels, booking price
cards, and currency-symbol lookup previously constructed a new
`Intl.NumberFormat` for each value. The shared formatter cache now reuses
configuration for repeated locale/options combinations.

| Helper             |   Before |    After | Speedup |
| ------------------ | -------: | -------: | ------: |
| Compact population | 76.46 ms |  3.63 ms |   21.1× |
| Exact population   | 56.07 ms |  1.25 ms |   44.9× |
| Booking prices     | 65.19 ms |  3.34 ms |   19.5× |
| Currency symbols   | 95.67 ms | 10.95 ms |    8.7× |

Each figure is the median of five sequential trials of 2,000 calls, after 100
warmup calls. Population and booking cases alternate en-US/de-DE; prices and
symbols cycle EUR/USD/JPY/CHF. Before/after output-length checksums match.
Tests additionally compare complete formatted values across locales,
currencies, compact/exact displays, and fraction settings. These are local
helper microbenchmarks rather than page-load or deployed interaction timings.

A single shared cache holds at most 64 formatters, evicting the least recently
used configuration. Values are never cached. Locale and options form the key;
changing either selects the appropriate formatter. Invalid configuration still
throws without removing a useful cache entry, so caller-specific fallbacks
remain intact.

The existing cache for currency amounts remains unchanged. An initial attempt
to route it through the generic cache added key-generation overhead to an
already fast path; that change was removed after measuring it. The optimization
applies to previously uncached helpers only. Whole-unit rounding, Stripe
zero-decimal handling, invalid-price labels, and currency-symbol fallbacks are
preserved.

The production build and existing startup/bundle gates pass. Initial static
imports change from 33 chunks / 1,610 KB raw / 490 KB gzip to 34 chunks /
1,611 KB raw / 491 KB gzip, reflecting the small shared helper. Cache tests
cover reuse, locale/options isolation, mutable option inputs, bounded LRU
eviction, and invalid configuration. Existing formatting and currency-provider
tests also run, alongside typecheck and lint.

Unfinished source and branch history are preserved. Benchmarks, original helper
copies, build logs, and preservation hashes are retained in the private sibling
archive under `queer-guide-archive/2026-11-29-cleanup/number-formatting/`.
