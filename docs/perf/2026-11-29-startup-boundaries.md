# Keep interactive forms and page fetchers out of startup

Measured on 2026-11-29 with the preserved unfinished working tree held constant.
Production builds used Node 24.20.0 and Vite 8.3.0, with the same dependencies,
minification, and source map settings. Output was kept in the private sibling
archive rather than adding generated files to the repository.

| Initial static import closure |   Before |    After |
| ----------------------------- | -------: | -------: |
| JavaScript chunks             |       37 |       33 |
| Raw JavaScript                | 1,644 KB | 1,610 KB |
| Gzip JavaScript               |   501 KB |   490 KB |

Global trip actions and post-login intent recovery previously imported the
selection and creation dialogs synchronously. Their destination autocomplete
also joined every page's graph. A shared lazy boundary now loads each dialog
only when its existing intent branch renders it. The button stays visible
while loading; callbacks, props, and the existing chunk retry mechanism are
preserved.

The currency selector imported a generic helper from the large
`usePageFetchers` module, pulling unrelated page and admin operations into the
same startup graph. It now reads the same ordered `code, symbol` projection
directly through the typed client. Its query key, infinite freshness, empty
state, and database/network failure behavior are unchanged. Page fetchers
remain available to the routes that need them.

The Vite build now walks static imports from its entry chunks and checks their
actual source module IDs. It rejects either dialog, destination autocomplete,
or the catch-all page-fetcher module in that closure, even when the bundler
merges the source into a differently named chunk. Dynamic imports are allowed.
This runs before source maps are uploaded or removed. The existing bundle
size and heavy-library checks remain in place.

Validation covers dialog activation and callback forwarding, currency choices
and failure states, eight positive/negative boundary fixtures, minification
fixtures, zero-error typechecks, ESLint, and a production build. Stale trip
dialog tests were supplied with their required router and current active-trip
setter mock.

The figures describe local bundle transfer size, not deployed LCP or interaction
latency. Raw build/module reports and preservation hashes are retained under
`queer-guide-archive/2026-11-29-cleanup/performance-followup/`.
