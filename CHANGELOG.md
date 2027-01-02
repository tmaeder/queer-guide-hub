# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Technical debt cleanup (2027-01-01)
- Remove 16 unused modules, 11 unused hooks and about 50 unused components, constants and types, with their tests. Fix the test that stopped the unused-code check from seeing anything in `src/`.
- Pin two mobile animation libraries to the last versions the Android release build passed with.
- Full list and open questions: `docs/audits/2027-01-01-tech-debt-sweep.md`.

### Batch geocoding
- Fill missing locations from verified, licensed Overture address points with source attribution, dry-run reports, safety checks and scheduled queue processing.
- Prioritize approved venues, then upcoming events; preserve existing coordinates and hold ambiguous matches for review.

### Profile photos
- Serve watermarked profile-photo previews to authorized visitors and keep originals owner-only.

### Media tags
- Share public pictures in a tagged media folder for 3 or 24 hours.
- Search glossary terms and aliases when tagging media. Glossary admins can open media filtered to the current tag.

### Safety-gated locations
- Redact geocoding and coordinate-fix audit history; run automatic historical redaction only when a source becomes gated. Existing gated history uses reviewed bulk cleanup.
- Accept city-centroid rounding at stored coordinate precision while retaining street and metadata privacy checks.
- Redact precise gated locations from revision history when records change or historical cleanup runs; compute metadata scrubbing once per payload.
- Store city-level locations on gated writes. Shield legacy precise locations from client reads and redact address columns from gated exports.

### Location import validation
- Repair common mojibake, reject QA names and replacement characters, and flag duplicate-source matches and mainstream events for review.

### Canonical places
- Keep ISO country codes when events and venues resolve a canonical city.
- Link existing city records to GeoNames without replacing city IDs. Keep original content city text and review ambiguous matches before applying them.

### Non-venue reclassification
- Preview streetless venue records that look like organizers or event series. Link reviewed rows to an existing organization or festival and retain redirects from old venue URLs.

### Content link hygiene
- Scan bounded link batches to keep scheduled work within the Worker request budget.
- Strip tracking parameters on save. Route recognized event sellers to the ticket field. Surface chain homepages and link health in Engine diagnostics.
- Check public links through a rate-limited queue. Stop on access blocks and honor robots exclusions.

### Event location review lifecycle
- Stop showing past events in venue-location review. A Cloudflare scheduled Worker records each archive batch before completing expired events.
- Bound timezone resolution so expiry previews stay within the scheduled Worker's request budget.

### Location queue geocoder retirement
- Add a retirement mode that pauses Photon lookups and preserves queued content while a replacement provider is evaluated.
- Claim approved venues with street evidence first, then upcoming events. Report queue counts and aggregate batch outcomes without recording addresses in error messages.

### Flyer builder with per-city QR tracking (2026-12-11)
- **Print flyers** on `/admin/content/redirects`: pick one of four designs (start page, events, venues, help), German or English, and the city (plus an optional spot) where the flyers will be handed out. It creates a tracked short link such as `queer.guide/go/flyer-events-zurich` and prints the flyer with its QR code, as A4 with four per page or A6 with 3 mm bleed for a print shop.
- Scans are counted per city because each city gets its own short link. The destination also carries `utm_source=flyer`, `utm_medium=print`, `utm_content=<city>` and `utm_term=<spot>`.

### Website enrichment review
- Review suggested contact details, addresses, canonical city links, and social profiles from first-party websites. Approval fills missing fields while preserving existing values.

### Personality portrait attribution (2026-12-04)
- Show the photographer and licence beneath public profile portraits, linked to the original image source. Match the displayed image to an active, public, unflagged asset; preserve biography and publication evidence.

### City scalars are checked against physics, and WolframAlpha is rejected on licence (2026-09-08)
- **`area_km2` and `elevation_m` had no validator branch anywhere in the pipeline**, population was checked only for `isFinite && >= 0`, and no section of `check-pipeline-health.mjs` read the validate stage at all. Measured on prod: **181** cities with an impossible area, 1 with an impossible elevation, **4 more populous than their own country**, 35 at an impossible density. El Reno held an area of 8,300,000,226 km²; City of Hamilton 1,138,110,000 km², about seven times the land area of Earth; Maui an elevation of 10,023 m, above Everest; Norfolk a population of 343,000,000, more than the entire United States.
- **The producer was a unit bug, and Calgary names it.** It stored 825,290,000 for a city of 825.29 km² — square metres under the km² label. `parseCityFacts` read a Wikidata quantity's `.amount` and ignored its `.unit`; sampling 15 cities on the live API found P2046 stated in `Q25343` (square metre) and P2044 in `Q3710` (foot). It now converts through an explicit table or **writes nothing**: an unrecognised unit is a measurement in an unknown scale, and the bare amount is exactly the defect. Every unit QID was resolved against the live label API rather than recalled — `Q2489629`, reached for as "are", is a Dutch cyclist.
- **Nothing overwrote these values; fill-if-empty protected them.** For **234 cities** the engine had already fetched the correct population, recorded it in `field_provenance.population.candidates`, found the column non-empty and correctly declined — Paris still carries Wikidata's 2,103,778 in provenance beside 12,000,000 in the column. A wrong *seed* value is permanent by design. This is why no new external source would have fixed it: the right answer was already fetched and already stored.
- **The repair retracts to NULL and never recomputes.** 58% of the impossible areas are a clean factor of 10⁶, which makes "just divide" tempting and wrong — the other 42% would acquire a *plausible* wrong number, which is never looked at again (El Reno becomes 8,300 km² for a city of ~44). A NULL is also self-healing: the unit fix is upstream and the backfill is fill-if-empty, so an emptied column refills correctly on that city's next visit. Retracted values are preserved under `field_provenance.<col>.retracted`.
- **The guard sits on the producer that actually wrote them, which is not the validator.** `validateCityNormalized` has exactly one caller, `pipeline-validate`, and it only ever reads `ingestion_staging`; all 181 rows came from `city-factual-backfill`, which `UPDATE`s `cities` directly. `plausibleCityScalar` (`_shared/city-scalar-bounds.ts`, one definition imported by both paths) is now called there before `addCandidate`, so an impossible value never becomes provenance either, and refusals are counted per run rather than dropped.
- **The bounds are warnings, never errors.** `pipeline-validate` turns any error into `rejected`, and the human-approval trigger promotes only `pending`/`needs_review` — a hard rejection is the one state an admin can never override. As errors these would have discarded a whole staged city, coordinates and legal payload included, because one number was wrong.
- **Density is reported, never retracted, and deliberately not ratcheted** — 33 rows survive by design. A density defect does not say *which* column is wrong (Paris holds a metro population over a commune area). The repair nulled 181 areas and the density arm requires a positive area, so those rows left the population by construction and re-enter it as they refill: the number is designed to RISE, and a shrinking baseline would red the build with no legal response.
- **New gate:** `city_scalar_defects()` + section 11b of `check-pipeline-health.mjs` — zero tolerance on the three single-column bounds, advisory on density, an **absent-key check** (a renamed key would arrive as `undefined` and report a clean corpus having measured nothing), and a **404-vs-5xx split** so a broken probe fails rather than warns. `retracted_pending_refill` excludes `qid_conflict` rows, which the backfill skips and which therefore can never refill.
- **The repair does not set `needs_attention`** — `run_city_trust_recompute` subtracts 0.15 for it (a trust penalty for a field completeness never reads) and `approve_city_review` clears it unconditionally, so it is both disproportionate and not durable. `field_provenance.<col>.retracted` is the record.
- **WolframAlpha is rejected, on licence, and this was the third proposal.** Its API terms forbid the one operation every ingest path performs: *"Your API Client is prohibited from caching Wolfram|Alpha content"*, and on termination *"delete all API Results in Your possession or control."* The free tier is 2,000 calls/month **non-commercial only**; commercial display requires a live embed with attribution. It also fails the rule against resolving an entity by name alone — free text in, `<assumption>` out. Recorded in `docs/architecture/open-data-integration.md` §3.4 so it is not proposed a fourth time. Note `countries.wolfram_enriched_at` remains load-bearing as the round-robin cursor in `pipeline-enrich-country-stats` and must not be cleaned up.

### STI guide redesigned as a wall chart — /tags/sti-guide (2026-09-04)
- **The transmission chart printed two of its four practice bands twice.** `sti_transmission_matrix()` returns practices unsorted (`mutual-masturbation` after `cunnilingus`, `scat` last) and the page grouped columns by run-length encoding arrival order, so it rendered six `colgroup` headers with "Anal sex & play" and "Oral & touching" at opposite ends of the chart. Grouping is now by key against a declared vocabulary (`groupPractices`), and an unknown group is kept under its raw key rather than dropped.
- **Every filled risk cell was drawn with no border, against an explicit contract.** `stiRisk.ts` states "never render a fill without it" because the tints measure under 3:1 against paper and clear WCAG 1.4.11 only against their ink edge — and its own test proves that. All 183 marks computed `border-width: 0`. There is now one `RiskMark` component, the only thing allowed to draw a fill, with a test that reads the produced DOM. The border colour is a mode-independent literal (`RISK_MARK_BORDER`): `border-foreground` would have inverted to paper in dark mode, on light tints, in the mode where it is hardest to notice.
- **Nothing on the page is diagonal any more.** Both wide tables rotated their column labels -45° in a 128px header — 23% and 28% of their height — and the labels overflowed the table box and drifted off the columns they named. Labels are upright and wrap in their own column.
- **The chart no longer has to be dragged.** The transmission grid needed 3.66× the viewport at 375px, so a phone showed 3 of 13 practices at a time; the testing table needed 640px in a 343px scroller and pushed "Sample" and "Vaccine?" off-screen. Below `lg` both become blocks — one per infection, worst route first. There is now no horizontal scroll container anywhere on the page at any width.
- **"Match & protect" is gone**, replaced by one block per prevention method carrying its description and the infections it covers. It was an 11×8 dot grid, 663px wide in a 1376px container, followed by the same eight methods repeated as a description list.
- **The testing bars now sit on a labelled 0–16 week axis** with ticks behind them, and each window's value is text beside its bar instead of inside it — at 375px "Rapid test / self-test · 12w+" had been wrapping to three lines inside a 28px box and rendering the overflow paper-on-paper, slicing the number in half.
- **A failed RPC said "0 infections across 0 practices"** over an empty but otherwise complete-looking chart. On a page about which activities carry risk, a blank grid reads as "no risk here"; it now says the reference could not be loaded and links the source.
- **A deep link to a plate no longer decays to plate 01.** `/tags/sti-guide#testing-h` scrolled correctly, then relabelled the route strip and rewrote the URL to `#transmission-h`.
- Also: an infection with no testing-window row vanished from "When to test" entirely, name and vaccine note included; `'toString'` passed the risk-key check and white-screened the route; "Protects against" ordering was whatever Postgres returned and disagreed with the same list on `/tags/<slug>`; the practice bands had `scope="colgroup"` with no `colgroup` elements to name.

### Marketplace Editorial Atlas — Wirecutter-style redesign (2026-05-24)
- **Editorial guides as first-class content** — `marketplace_guides`, `_picks`, `_sections`, `_reads` schema with RLS; admin authoring at `/admin/marketplace/guides` (publish gate: ≥80-char intro + hero + ≥3 picks + ≥1 `top`).
- **New routes** — `/marketplace/guides` index, `/marketplace/guides/:slug` Wirecutter-style detail page with hero, intro, tiered PickBlock (sticky image on desktop, pros/cons, shop-now CTA with `rel="sponsored nofollow"`), "At a glance" comparison table, `Article` JSON-LD.
- **GuidesStream on `/marketplace`** — personalized guide cards (16:9 hero, eyebrow + dek italic, "Why this guide?" chip).
- **Personalization scorer** — `public.recommend_guides(user_id, limit)` SQL: city match + interest overlap (jaccard) + category affinity + freshness decay + editorial boost + continue-reading; demotes already-completed + stale. `boost_reason` emits the dominant positive contributor.
- **Filter polish (Phase 1)** — community-owned chips, currency, last-verified window, hide sold-out switch, minimum LGBTQ+ relevance slider. Empty state rewrites to "No {filter X} listings in {Y}." with concrete loosening suggestion.
- **"Featured in" backlinks** — listing detail pages show tier chip + rationale pull-quote linking back to the guide; merchant pages get a 3-up rail of guides featuring any of their products. Pure-additive — renders nothing when there are no appearances.
- **Reading tracking + streak** — `useGuideReadTracker` upserts `marketplace_guide_reads` on guide-detail mount, auto-completes at 90% scroll. `marketplace_guide_reading_streak()` SQL counts consecutive ISO weeks. ContinueReadingRail on `/marketplace`, plain-text streak caption only when ≥2 weeks (no shaming on loss).
- **Local Supporter** — per (user, city) score: +5/saved queer-owned listing in city, +2/completed guide pick in city, +10/in-city review, −1/week decay, capped 0–100. Tiers: Visitor / Local / Local Supporter / Champion. `/marketplace/missions` page aggregates streak + in-progress guides + per-city scores; CityDetail surfaces a quiet caption when score > 0.
- **Edge functions** — `marketplace-recommend` (wraps the scorer, resolves user from JWT, returns featured-first for anon), `geo-resolve` (CF-IPCountry/CF-IPCity → cities lookup for soft anon personalization, no IP storage).
- **Soft anon personalization** — IP-geo through CF headers; `home_city` candidate via `cities` lookup. Falls back to country-only when CF-IPCity not available.
- **Index cleanup (Phase 6)** — dropped `price-drops` and `most-relevant` rails on `/marketplace` (redundant with the guide stream); kept `new` + `featured` for chronology + manual editor curation. Dead legacy sort tokens removed from `VALID_SORTS` (`LEGACY_SORT_MAP` still coerces old URLs).
- **Admin sidebar** — Marketplace Guides nav entry under Content with `marketplace_guides` count badge.
- **Design** — strictly monochrome, no new tokens. Italic dek as the one editorial flourish; tier labels are typographic ("OUR PICK"); no badge icons; functional motion only; semantic radius trio throughout.

## [1.1.0] - 2026-05-21

### Added
- **Chrome extension** (`extension/`) — capture venues, events, hotels, marketplace items, and news from any webpage. Submissions flow through the same review pipeline the scraper uses.
- **`workers/submit/`** — Cloudflare Worker that verifies user Supabase JWTs and stages submissions into `ingestion_staging`. Shares the scraper's stable hash so dedupe works across both sources.
- **Four new Cloudflare Workers** — `geo` (geocoding proxy), `image-cdn` (image transform + cache), `image-ingest` (R2 mirror with SHA-256 dedup), `trip-inbox` (trip-planning ingestion).
- **Two-pane InstantSearch popover** — global search now shows results and previews side by side.
- **Queer-first `/places`** — top destinations, legality badges, neighborhood zones, pride-first photography. Long-tail filtering instead of dumping everything.
- **3-zone Neighborhoods tab** with editorial whitelist for Popular Destinations (no more raw population sort).
- **`/resources` rework** — help-first layout, paginated tag search, topic hubs moved to Supabase, full i18n coverage across 10 locales.
- **StatusBadge component** + monochrome recharts palette (`src/lib/chartPalette.ts`).
- **Semantic radius trio** — `rounded-container` (16px), `rounded-element` (8px), `rounded-badge` (4px). One source of truth for the entire visual rhythm.
- **Typography token registry** — `--text-hero-xl`, `--text-hero`, `--text-display`, `--text-headline-lg/-`, `--text-title`, `--text-body-lg`, `--text-15`, `--text-13`, `--text-xs2`, `--text-2xs`, `--text-3xs`, `--tracking-label`. ESLint guards block arbitrary `text-[NN]` values in admin, warn in public.
- **`docs/SEO.md`**, axe baseline doc, design-token docs.

### Changed
- **Design system → monochrome.** Black/white + grayscale only across public UI. Removed brand magenta, decorative shadows, gradients, Aurora, ScrollReveal, SpotlightEffect, TextGenerateEffect, WordRotate, MagneticButton, Parallax, and other Aceternity components from the public tree. Aceternity remains usable in `/aceternity` showcase only.
- **Strict 8 pt spacing grid.** Odd-step Tailwind utilities (`p-3`, `gap-3`, `p-5`, …) removed across 1600+ sites. `.5` increments stay for icon-level offsets.
- **Inline style → className codemod** across ~1700 sites. Icons use Tailwind sizing instead of inline `style={{ width, height }}`.
- **`/travel`, `/marketplace`, `/news`, `/events`, `/venues`, `/places`** — chrome reduced, hierarchy tightened, low-signal entries hidden, default query limits raised so Asia/Africa stop disappearing.
- **Search-proxy worker config** — dropped non-existent hotels/festivals indexes.
- **Sync `news_articles` pipeline** is now the canonical news path (cron `0 * * * *` → `wf-news-pipeline` → 10-node DAG with fingerprint dedup, auto-pause sources at 8 consecutive failures).
- **Marketplace pipeline hardened** — multi-source fan-in (Awin + Shopify + Etsy), Claude Haiku LGBTQ+ relevance gate, price-history tracking, image mirror to R2, link-rot sweeper.

### Fixed
- **Accessibility** — axe baseline now 0/0/0/0 across 17 production routes. Closed 6 axe regressions, 3 horizontal scrollers made keyboard-accessible, DB category colors darkened to clear 4.5:1 on white, FloatingInput peer-CSS resolution preserved, `prefers-reduced-motion` honored on crisis/safety pages.
- **WCAG tap targets** — 44pt minimum across the app.
- **Performance** — non-layout hover transforms, `scaleX` progress bars instead of width animation, memoized expensive components, explicit image dimensions to stop CLS.
- **Responsive widths** — tables overflow cleanly on narrow viewports.
- **`workers/image-cdn`** — dropped broken Cloudflare Image Resizing path.
- **`workers/submit`** — migrated to Zod 4 `z.record` signature.
- **Hooks** — adopted `eslint-plugin-react-hooks` v7 and fixed 1 real bug it surfaced.
- **`/places`** city query limits raised; `refuge-restrooms` excluded by data_source mismatch fix.

### Security
- Bumped `ws` to 8.20.1 across all workers (CVE-2026-45736).
- Pinned `brace-expansion` ≥5.0.6 (DoS).
- `jose` 5.10.0 → 6.2.3 in `workers/submit`.

### For contributors
- **Toolchain bump** — TypeScript 5.8 → 6.0, Vite 6 → 8, i18next 25 → 26, jsdom 28 → 29, Zod 3 → 4, ESLint 9 → 10, `@types/node` 22 → 25, lint-staged 16 → 17, Playwright/Sentry/pg minor sweeps.
- **Build** — swapped `@vitejs/plugin-react-swc` for `@vitejs/plugin-react`; added manual chunks for `@xyflow` and `@dnd-kit`.
- **`tsconfig`** — dropped deprecated `baseUrl`.
- **ESLint** — color, radius, spacing, and shadow rules now error in public tree, warn in admin.
- **i18n** — full key coverage on `/resources`, `/events`, `/travel`, `/places`; backfill across de/fr/es/it/pt/ja/ko/zh/ru/ar/en (11 locales total).
- **CI** — i18n-check always runs on PRs so the required check resolves; PR smoke retargeted at PR build; dependabot now sees every worker `package-lock.json`.
- **Docs** — `CLAUDE.md` repo counts synced (edge fns 180, migrations 315), typography + spacing rhythm codified, design system files documented.

## [1.0.1] - 2026-04-18

### Fixed
- Correct useEffect dependency array syntax and remove unused useAuth() calls in feedback component
- Remove non-existent hotels and festivals indexes from search-proxy worker config

### Chore
- Update search-proxy worker submodule reference

## [1.0.0] - 2026-04-15

Initial release
