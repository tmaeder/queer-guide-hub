# Tech-debt sweep — 2026-12-11

Scheduled, autonomous cleanup run, following `2026-12-04-tech-debt-sweep.md`.
Same rule: delete only what is proven dead, and report anything that cannot be
undone (production DDL) or that changes behaviour. Every figure was measured in
this run (root workspace installed; sub-workspaces were not, so their
dependency verdicts were not re-checked).

## Changed

| Change | Evidence |
|---|---|
| `knip.jsonc`: the root workspace now covers `workers/redirect-qr`, `workers/redirect-domains` and `workers/atproto-handles` | These three workers have no `package.json`, so they run on root dependencies, but knip ignores a `workers/*` directory without a `package.json` and the root globs did not include them. That is why `jpeg-js`, `pngjs` and `@types/pngjs` were reported as unused root dependencies in every sweep since 11-27: `workers/redirect-qr/render.ts` imports both. With the change knip reports **0 unused dependencies** in the root, and the three workers add no new findings. The false positive is gone at its cause instead of being re-explained each week. |

Nothing was deleted: no file, dependency or export could be proven dead.

## Code and dependencies (knip, root workspace)

- Unused files: 1, `supabase/functions/_shared/profession-keywords.d.ts`. False
  positive: it is the type declaration for `profession-keywords.js`, which
  TypeScript resolves implicitly. Kept.
- Unused dependencies: **0** (was 3, see above).
- Unlisted: `miniflare` (4 test scripts) and `@atproto/lexicon` (1 test). Both
  resolve as transitive deps of `wrangler` and `@atproto/api`. Declaring them
  would pin `miniflare` to the beta version wrangler pulls; left as is.
- Unused exports: 43 + 8 types (36 last week). Each was checked by counting
  references inside its own module. Every one is used internally, mirrored in
  `src/lib/social/registry.ts` (`_shared/social.ts`), called from a workflow
  (`reconcileTripAccounts` in `e2e-nightly.yml`), or a documented constant
  added today (`ASSOCIATION_LEGAL_NAME`, the neutral legal name that keeps
  "Queer Guide" off bank statements). Dropping `export` keywords would be
  churn, not dead-code removal.

## GitHub Actions: last 100 scheduled runs

No step was removed. The failing scheduled workflows report real faults:

- **`Lint & a11y gate` (2026-12-11)**: `e2e/a11y-header.spec.ts` fails in the
  Playwright + axe job: "the open search panel IS the element the input points
  at" (`locator.fill` timeout) and "Header mobile a11y › search opens the
  discovery hub" (trigger not found). The same job passed on 12-10, so a
  header or search change merged in between broke either the header or the
  spec. Needs a look.
- **`Data Quality Gates` (12-10 and 12-11)**: step "City quality has not
  regressed" fails with `city_quality_scorecard unreadable (HTTP 500)`.
  Measured in this run: `public.city_quality_scorecard()` is cancelled by an
  8s `statement_timeout` inside `_city_quality_full_profile`, so PostgREST
  returns 500. This is a performance regression in that function, not a
  broken check.
- `E2E Nightly`, `Pipeline Health Check`, `Trust & Safety Gates`: production
  monitors, unchanged from the last report.

## Database: nothing dropped

Unchanged from 11-27 and 12-04: dropping production tables through an
auto-applied migration cannot be undone, so candidates are reported, not
dropped (`security_monitoring`, `suspicious_activities`, `role_audit_logs`,
`user_sessions`, `push_notification_logs`, `profiles_audit_log`,
`scraper_stays`; the first six are referenced by the GDPR erase function).

## Still open

- `PATTERN_PHRASES` in `supabase/functions/_shared/news-quality/junk-phrases.ts`
  is still never applied. Wiring it in changes published news text, so it is
  a product decision.

## Not covered

- Sub-workspaces (`workers/*` with a package.json, `scraper`, `extension`,
  `mobile`) were not installed this run.
