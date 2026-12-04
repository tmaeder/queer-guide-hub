---
version: 1
slug: "src-pages-knowledgeplaces-tsx"
primary_target: "src/pages/KnowledgePlaces.tsx"
related_targets: ["route:/knowledge/places"]
---

# Surface brief: Knowledge Places

## Overview

Scope: `src/pages/KnowledgePlaces.tsx`, `/knowledge/places`, and localized equivalents. Authority remains `PRODUCT.md`, root `DESIGN.md`, the SUBWAY MAP system, and approved `docs/plans/2026-12-04-knowledge-places-design.md`. User approved `.impeccable/mocks/places-magazine/a.png` with “A, approved. Build it and deploy.” Its matching JSON records the prompt and approval. Existing News bento conventions inform this surface; `.impeccable/surfaces/news.md` remains News-specific.

Places opens as a destination magazine before the complete country → city → queer village directory. The approved magazine replaces the earlier Atlas opening. Conceptual skyline imagery and fabricated peer labels in the mock are composition references only; production uses real country photography, canonical Knowledge peers, and existing records.

## Colors

Reuse existing track pink for Germany, track-ring ink with white text for Mexico, and track blue for Switzerland. Yellow groups featured city links; green identifies inactive continent controls while active selection inverts ink/paper. Directory panels use existing paper/card and muted roles. Keep authoritative token values rather than copying approximate mock colors. Color supports visible labels and selection semantics.

## Typography

Keep Anton display and DM Sans body. Country tile titles use DM Sans bold at title rank on phones and Anton headline from medium widths, preserving the existing rank-four face rule. Compact masthead uses headline sizing on phones, display from small widths and hero from medium widths, with lede and labelled global search beside it on desktop. Germany leads at display/hero scale; smaller features use headline sizing, growing at very wide widths. Titles wrap naturally. Visible actions use localized “Country guide” and “Browse all places”; new editorial keys are translated across all eleven supported locales.

## Layout

Places shares the compact canonical peer row before its pink masthead and blue search, followed by the approved magazine. Keep shared `PageContainer` alignment, panel radii, and (16px) bento gaps. From (1024px), opening uses twelve columns: Germany spans seven columns and two rows; Mexico and Switzerland each span five beside it. Features stack Germany, Mexico, Switzerland on phones, followed by yellow city links, continent controls, compact directory card, and country index. Content determines height; no fixed text heights.

Dedicated photographs sit above feature text. Desktop lead frame is 16:5 and smaller frames 16:3; phone frames are 16:7. Linked image credits remain visible. Yellow city links wrap and include only available existing records. Desktop continent controls and the compact directory/count/filter card share a two-to-one row; phones stack them. Initial country filtering lives in this card, then moves to the desktop country sidebar when details are visible.

Initial directory groups all countries into photographic continent chapters (250 countries in captured data). Each chapter previews four countries; Show all reveals its complete alphabetic list. Europe previews France, Germany, Spain and Switzerland; North America previews Canada, Costa Rica, Mexico and United States. Other chapters preview their first four alphabetic countries. Tiles use four columns from (1280px), two on phones, with country names and real city/village counts on white bodies. Chapter headings use existing track colors and a hairline. Country filtering searches the complete corpus and expands matching chapters. Continent selection scopes these chapters; country or global-search selection reveals existing hierarchy. Desktop pairs a compact sticky country index with details; phones use a labelled country selector before details. Country summaries retain guide links, counts and available existing photography; village summaries precede alphabetic cities, quieter region names and nested village links. Preserve city pagination and village expansion.

## Elevation & Depth

Solid color, imagery and grouping provide hierarchy. Feature hover moves slightly with existing duration tokens; reduced motion suppresses the transform. Keep inset whole-tile focus rings and shared control focus treatment. No Places-specific shadow scale.

## Shapes

Reuse panel/container/element radii. Clip feature media inside panels; retain independent magazine credit targets above sibling whole-tile country links. Country chapter tiles use (16:9) media frames and independent credits below the white country button area. Use existing touch targets, line icons and controls; no invented navigation or ornamental card system.

## Components

Global search remains labelled and URL-backed through `q`, clears country/continent scope while preserving unrelated parameters, and skips the magazine. Country and continent remain URL-backed; selection focuses the directory. Peer and continent scrollers reveal active choices and remain keyboard accessible. Keep loading, retry, empty/no-match, counts and complete paginated public records. Preserve missing-parent groups, countries without cities, deduplication, localized canonical entity links and public access policies.

**Loading behavior.** Country preview shares one cached country request with the full directory. Magazine renders as soon as countries arrive, reserving city-link geometry while cities load. City pagination uses bounded batches of four requests; complete counts appear only after the full directory resolves. Chapter photos mount near the viewport through the shared deferred section with reserved geometry. Genuine photo failures collapse the media while country actions remain usable. Country-only magazine remains visible if the full directory requires retry.

**Runtime asset provenance.** No new raster is shipped. Existing country image records resolve through the established image pipeline: Germany shows Berlin CSD 2019 by Lucas Werkmeister (CC BY 4.0); Mexico shows Mexico City Pride by Eduardo González (Pexels); Switzerland shows Lake Geneva by Manish Jain (Pexels). Preserve each record's metadata, alt text, visible attribution/license and independent source link. Genuine failed media collapses. The approved generated mock remains a design reference, never factual destination photography. The existing inventory in `.impeccable/review/places-magazine/design-contract.md` extends these real photos rather than copying conceptual imagery.

## Do's and Don'ts

- **Do** preserve directory hierarchy, URL state, search parent context, orphan groups, pagination, translation and destination routes.
- **Do** keep every country reachable through chapter expansion and full-corpus filtering; curated previews do not replace complete access.
- **Do** retain independently operable photo credits and whole-tile country links.
- **Don't** turn this Places composition into a global Knowledge introduction requirement or replace existing tokens.
- **Don't** invent destination claims, ratings, data imports, safety assertions or factual images.

Implementation evidence: `src/pages/KnowledgePlaces.tsx`, `src/components/knowledge/CountryCatalogue.tsx`, `src/components/knowledge/KnowledgeHeader.tsx`, and `src/hooks/useKnowledgePlaces.ts`. Approved chapter reference: `.impeccable/mocks/country-index/hybrid.png` and its approval sidecar. Screen evidence: `.impeccable/review/country-index/desktop-full.png`, `mobile-full.png`, `desktop.png`, and `mobile.png`. Browser checks verify all 250 country actions, chapter expansion, full-corpus filtering, continent scope, destination hierarchy, genuine photo failure, two-column phones and zero accessibility violations. Finish reviewer reported **ship**, with no material fixes. Local Chrome loading measurements are preliminary until repeated against deployment. Existing country photos, missing images and flags remain record truth; no new image system or global tokens canonized.


## Selected-country village and city extension

Approved reference: `.impeccable/mocks/city-village/a.png` and its `.png.json` sidecar, approved with “A, approved. Build it and deploy. Keep the page loading fast.” This extends the existing Places bento only beneath the selected-country summary; the magazine, country chapters, sidebar/phone selector and native hierarchy remain authoritative. Implementation lives in `src/components/knowledge/PlaceBento.tsx`, `src/hooks/useKnowledgePlacePhotos.ts` and `src/pages/KnowledgePlaces.tsx`.

**Village composition.** Use a four-column grid from (1280px) and two columns below, with existing (16px) gaps and panel radii. The first village spans two columns: half-width desktop and full-width phone, in track pink. Ink/white and cyan/ink companions follow; remaining cards use white paper. The sixth preview spans two columns. A media-bearing lead spans three desktop rows, including its loading reservation; genuinely absent or failed media collapses that row span and photo/credit region while retaining the card. Show the first six villages, with the existing labelled expansion exposing all records and retaining parent-city context. The lead title uses Anton (32px phone; 48px from medium widths). Smaller village titles use DM Sans (700) on phones and Anton (32px) from medium widths.

**City progression.** Keep alphabetical row-major order, three equal columns from (1280px), two on phones, quiet region labels, DM Sans bold names and visible arrows. Only the first three displayed cities may carry optional photographs; all subsequent cards stay compact. Preserve the existing initial 36 cities and 36-record Show more increments, complete corpus search and counts. Whole-card city/village links retain localized canonical routes; nested village links and genuine photo-source links stay independently operable above the card link. Native headings, semantic lists, focus treatment, search context and directory hierarchy remain intact.

**Optional media and loading.** Keep photo metadata outside the existing core directory payload of roughly 19,000 cities. At most two separate public photo queries serve a selected country: one lead-village ID and the first three city IDs. They share a 15-minute cache and mount only within (200px) of the viewport; the default country index adds no village/city photo queries. Existing city curated/flagged-image policy remains authoritative; villages use their actual image URL and metadata. Use only real record media, descriptive alt text and actual available attribution/license/source links. Missing photos, failed photos or optional-query errors leave usable text cards without fabricated credits, country-photo substitution or synthesized destination imagery. No new shipping raster is introduced.

**Evidence and finish.** The actual first German village and first three German cities return null image sources: the image-free German cards are genuine record truth, not a simulated failure or substituted asset. The approved mock's photographs and credits are illustrative only. Contract: `.impeccable/review/city-village/contract.md`; scoped screenshots: `desktop.png` and `mobile.png`; full-page counterparts: `desktop-full.png` and `mobile-full.png` in that review directory. Desktop evidence shows the compact image-free mosaic and three city columns; phone evidence shows two columns, natural title wrapping and pagination expanded to 72 cities. Finish reviewer disposition: **ship**, with no material fixes within the approved scoped design. Deployment and live verification remain parent workflow responsibilities; these captures do not establish a live deployment.

Not canonized: this selected-country composition, optional-photo budget and approved mock imagery create no global DESIGN rules, token changes, new imagery system or wider Knowledge layout requirement. Earlier magazine and country documentation remains unchanged.
