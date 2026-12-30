# Defer the diagnostics SDK until consent

The production entry statically imported the Sentry SDK through initialization
and several reporting helpers. Its 557 KiB chunk was fetched by every page,
including visitors who had not enabled diagnostics. Gating `Sentry.init` alone
did not defer the import.

`src/sentry.ts` now owns the dynamic SDK import, initialization, and reporting.
Callers use small typed helpers or a callback that keeps scoped SDK operations
together. Concurrent reports wait for the same initialization promise; consent
is checked before loading and again before initialization/reporting. Loader and
reporter failures are contained. Initialization options and anonymous user
filtering remain intact.

The loader has its own `diagnostics-loader` chunk name to distinguish it from
the SDK in bundle checks. The SDK itself is forbidden in the entry's static
dependency graph, and the raw entry budget is reduced from 2600 to 1900 KiB.
The check accepts an optional build-output directory for isolated comparisons.

## Production bundle comparison

| Initial static JavaScript dependencies | Before | After |
| --- | ---: | ---: |
| Raw size | 2225 KiB | 1669 KiB |
| Sum of gzip-compressed chunks (level 6) | 697 KiB | 515 KiB |
| SDK in HTML modulepreloads | Yes | No |

This is about 25% less initial raw JavaScript and 26% less gzip data. The sum
covers static imports from the HTML entry, excluding route chunks loaded later.
It measures build output, not live LCP, network timing, or total application size.
Consenting visitors still download the SDK asynchronously. Build times varied
under concurrent checks and are not a controlled performance benchmark.

Builds used the installed dependencies and current checkout, writing to isolated
local directories. The updated gate passes the final build and rejects the
previous eager-SDK build. Focused tests cover consent, concurrent reporting,
withdrawal while loading, opt-in without reload, initialization retries, reporter
failures, and the existing error-boundary/realtime/telemetry callers.

The [Sentry API reference](https://docs.sentry.io/platforms/javascript/guides/react/configuration/apis/)
documents the existing initialization and reporting APIs. No SDK dependency or
deployment configuration was replaced.
