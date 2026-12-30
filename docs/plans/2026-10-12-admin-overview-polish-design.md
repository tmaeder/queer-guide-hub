# Admin overview reliability and polish

Status: approved, implemented, deployed and verified live on 2026-10-12.

## Evidence and scope

The live `/admin` overview reports an unreadable system status. Its four health
sources share an all-or-nothing query, while queue-count errors are converted to
an empty successful payload. This can conceal known failures or falsely show
“All clear”. Live mobile and desktop inspection also found unformatted large
counts, ambiguous missing shortcut counts and no visible refresh progress.

Preserve the current paper/ink design, canonical routes, queue risk ranking,
role rules, request budget and existing local admin refinements.

## Approved design

- Surface queue-count errors with Retry. Retain cached counts with an explicit
  stale-data explanation; never represent an unreadable queue as clear.
- Settle each health source independently, retain known failures, name unavailable
  sources and provide Retry. Claim health only when every source is available.
- Show refresh progress, prevent concurrent manual refreshes and respect reduced
  motion.
- Format exact queue counts with separators. Keep queue identity and count on
  the first mobile row; let safety, overdue and impact badges wrap beneath.
- Distinguish loading shortcut counts from unavailable counts and real zeroes.
- Keep section headings readable and preserve the existing feed/rail hierarchy.

## Alternatives considered

A cosmetic-only pass leaves misleading status behavior. A complete admin
redesign expands scope unnecessarily and overlaps recent approved refinements.
The focused reliability-and-polish pass addresses the observed issues first.

## Verification

Test returned and rejected source failures, partial success, complete health,
queue read failures, cached data, retries and role gates. Run focused admin tests,
changed-file lint, the typecheck ratchet and production build. Inspect desktop and
mobile renders of populated and error states. Record any production verification
limits without claiming deployment.

## Completion evidence

- Queue RPC failures now reject instead of returning an empty success. The
  overview shows Retry and explicitly identifies cached counts as potentially stale.
- Health sources settle independently. Known failures remain visible alongside
  unavailable source names. Clear status requires all sources to succeed; the
  grouped health query does not automatically repeat all four reads on failure.
- Refresh has visible busy state. Queue labels and formatted counts remain
  readable with wrapping badges. Missing inventory counts have explicit loading
  and unavailable states; real zeroes remain zeroes. Section headings are legible.
- 58 tests passed across five focused dashboard, queue, query and sidebar suites.
  Changed-file ESLint and the final production build passed. Existing large-chunk
  build warnings remain.
- The final repository typecheck ratchet passed with no new errors. Existing
  baseline type errors are not represented as a clean full typecheck.
- Local fixture inspection covered 1280px, 1440px and 390px with zero horizontal
  overflow. Browser interactions verified health-source recovery, queue-count
  recovery, absence of false clear states, and keyboard queue navigation with
  visible focus. No runtime errors were observed in the verification tab.
- Automatic Impeccable hooks reported no deterministic findings on edited UI.
  Render inspection also corrected the wrapping status indicator on mobile.

Screenshots, fixtures, query-state evidence and check logs are saved in
`/Users/tobiasmaeder/queer-guide-hub/outputs/admin-overview-polish`.
The runtime evidence uses fixture data. The local verification did not deploy or perform permission changes or database writes. Existing local refinements are preserved.

## Production deployment

The approved overview improvements shipped via source PR #4362 and consolidated
release #4358 at main commit `51a1398ae97c0a1f7c14a74abba2dfc5367af806`.
Review remains the admin home; the operational Overview and retained Engines
panels are tabs at `/admin/diagnostics`. The corrected refresh indicator follows
the Subway design contract without rotating animation.

All required release checks passed, including 16,635 tests across 1,731 files.
Cloudflare Pages deployment run `38301513481` succeeded, and the production
`build-id.txt` matches the released commit. Authenticated live checks verified
Overview, Engines, Review navigation, formatted counts and refresh progress.
The previous unreadable system status is replaced by real gate/pipeline results.
Desktop (1440px) and mobile (390px) show zero horizontal overflow; no console
errors were observed. Live screenshots and release evidence are saved alongside
the local verification artifacts in `outputs/admin-overview-polish`.
