# Build tooling cleanup

The first cleanup pass was committed as `86226141c`, using an isolated index to
exclude the existing Vite deployment changes and error-boundary test fixes.
The following pass continues the approved maintenance and performance scope.

## Local typechecks

`npm run typecheck:fast` opts into TypeScript's incremental state under the
ignored `.tmp/typecheck/` directory. The cache is separate for each project,
compiler installation, dependency lockfile, and checkout. Diagnostics still
pass through the same baseline ratchet; errors are not suppressed or rebaselined.

`npm run typecheck` remains a full check, including in CI. Baseline writes reject
the incremental flag. The runner also treats compiler termination by a signal
as failure, even if partial diagnostics were printed before termination.

The tooling tests introduce an error, check that it remains visible on an
unchanged cached run, compare cached and full diagnostics, then fix it. CI runs
these tests through `npm run test:tooling` before its existing full checks.

See the [TypeScript incremental option](https://www.typescriptlang.org/tsconfig/incremental.html)
for the underlying build-state cache. This is local iteration tooling; full CI
checks remain authoritative.

The completed [full and cached benchmarks](2026-11-29-typecheck-benchmarks.md)
measured 59.09 s for the full-check median and 3.58 s for the warm-cache median,
with the same diagnostic count in all six sequential runs.

## Production minification

The installed Vite 8 build warned that its old esbuild transform options were
ignored. It also used the deprecated esbuild minifier, creating a separate
JavaScript plugin step for each output chunk.

The config now uses native Oxc minification, with console/debugger removal in
`build.rolldownOptions.output.minify.compress`. Rolldown's current names replace
the deprecated `rollupOptions` and `advancedChunks` aliases. Chunk groups and the
explicit MapLibre worker bundling remain the same. Development stays unminified.

| Initial static JavaScript graph | Previous pass | Native minifier |
| --- | ---: | ---: |
| Raw size | 1669 KiB | 1641 KiB |
| Sum of gzip-compressed chunks (level 6) | 515 KiB | 499 KiB |
| Initial chunks | 34 | 34 |
| All JavaScript chunks | 615 | 615 |

Production/development fixture builds verify the emitted statements and execute
the output to confirm the retained behavior. Browser checks exercised `/help`
and `/privacy` in both builds without page-level JavaScript errors. Bundle gates
verify route-only dependencies remain lazy and MapLibre's worker is self-contained.
These are local checks, not deployed performance or Core Web Vitals measurements.
Build timings were affected by concurrent work and are not a controlled benchmark.

The [Vite migration guide](https://vite.dev/guide/migration#javascript-minification-by-oxc)
documents the native minifier and the replacement for `esbuild.drop`.

## Root dependency audit

`npm run knip:root` audits the installed root independently of missing extension
and Worker dependencies. Wrangler is retained: operational shell scripts invoke
it, although those calls do not form JavaScript imports.

The initial root audit found three unresolved imports in unfinished backend code:
two sites imported `pipeline-commit/combine-sources.ts`, and one imported
`_shared/marketplace-book-identity.ts`. A subsequent import repair restored both
modules and their three missing shared dependencies from existing Git history
(`0d8af02de`), without changing the unfinished callers. The root dependency audit
now reports zero issues. Seven offline Deno tests cover edition identity, gap
preservation, batched RPC arguments and concurrency evidence, review gating, error
propagation, and bounded batches. No database schema or deployed data was changed.
