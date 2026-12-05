# Startup, Travel, gallery and field performance

User approved implementation, deployment and production E2E for all five improvements.

Cold Chrome baseline: 390px, DPR2, 1.6Mbps, 150ms latency, 4x CPU. Category first content 5.28s / image LCP 10.00s; product first content 5.18s / image LCP 9.85s. Category loads 849KB compressed JavaScript; app startup accounts for 331KB. Initial API work starts around 5s. Raw startup includes 170KB homepage network geometry and unopened account/Hub/submission UI.

Prefer removing unnecessary startup imports and serial requests over delaying the entire app or adding another rendering framework. Preserve consent, authentication, safety filters, keyboard operation and cache revocation.

1. Startup: split homepage-only code and interaction-only menus from common startup; measure the same cold profiles again. Avoid duplicate eager/lazy code and reserve existing geometry.
2. Travel: profile the current station-pool plan under both roles; preserve exact rows, aggregates and safety semantics while reducing work. Deploy through a forward migration only if SQL changes are needed.
3. Gallery: active hero first, small thumbnails only when visible; warm at most adjacent slides after hero completion. Keep keyboard navigation and source upgrades stable.
4. Budgets: extend existing build and browser gates with measured startup, image and layout limits; never loosen existing checks to obtain green CI.
5. Monitoring: extend existing consent-gated first-party Web Vitals with image timing/failure and build attribution, bounded sampling, and no image URLs or personal identifiers.

Validation: targeted unit/integration tests, build/type/lint and SQL parity as applicable; protected PR release; verify actual live build/migration; run production flows and cold performance/image profiles. Compare before/after under identical emulation; retain failures in audit artifacts.

The initial image budget exposed a Pexels hero falling back to its 499KB AVIF master: the transformation returned 415/9520. Explicit `fm=webp` produces a supported master. Keep its ownership key and conditional erasure-safe repair, isolate its source cache with `webp-v3`, and require the Worker capability before publishing new client URLs. Actual image/layout budgets run after Pages deployment; deterministic startup byte budgets run on PRs. Read-only production parity checks preserve all 561 anonymous and 966 signed-in station rows, including all deterministic fields and earliest-visible-title validity.
