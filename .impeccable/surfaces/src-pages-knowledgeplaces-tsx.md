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

Keep Anton display and DM Sans body. Compact masthead uses headline sizing on phones, display from small widths and hero from medium widths, with lede and labelled global search beside it on desktop. Germany leads at display/hero scale; smaller features use headline sizing, growing at very wide widths. Titles wrap naturally. Visible actions use localized “Country guide” and “Browse all places”; new editorial keys are translated across all eleven supported locales.

## Layout

Places shares the compact canonical peer row before its pink masthead and blue search, followed by the approved magazine. Keep shared `PageContainer` alignment, panel radii, and (16px) bento gaps. From (1024px), opening uses twelve columns: Germany spans seven columns and two rows; Mexico and Switzerland each span five beside it. Features stack Germany, Mexico, Switzerland on phones, followed by yellow city links, continent controls, compact directory card, and country index. Content determines height; no fixed text heights.

Dedicated photographs sit above feature text. Desktop lead frame is 16:5 and smaller frames 16:3; phone frames are 16:7. Linked image credits remain visible. Yellow city links wrap and include only available existing records. Desktop continent controls and the compact directory/count/filter card share a two-to-one row; phones stack them. Initial country filtering lives in this card, then moves to the desktop country sidebar when details are visible.

Initial directory exposes all countries without a selected detail pane (250 countries in captured data). Country, continent, or global-search selection reveals existing hierarchy. Desktop pairs a compact sticky country index with details; phones use a labelled country selector before details. Country summaries retain guide links, counts and available existing photography; village summaries precede alphabetic cities, quieter region names and nested village links. Preserve city pagination and village expansion.

## Elevation & Depth

Solid color, imagery and grouping provide hierarchy. Feature hover moves slightly with existing duration tokens; reduced motion suppresses the transform. Keep inset whole-tile focus rings and shared control focus treatment. No Places-specific shadow scale.

## Shapes

Reuse panel/container/element radii. Clip feature media inside panels; retain independent credit targets above sibling whole-tile country links. Use existing touch targets, line icons and controls; no invented navigation or ornamental card system.

## Components

Global search remains labelled and URL-backed through `q`, clears country/continent scope while preserving unrelated parameters, and skips the magazine. Country and continent remain URL-backed; selection focuses the directory. Peer and continent scrollers reveal active choices and remain keyboard accessible. Keep loading, retry, empty/no-match, counts and complete paginated public records. Preserve missing-parent groups, countries without cities, deduplication, localized canonical entity links and public access policies.

**Runtime asset provenance.** No new raster is shipped. Existing country image records resolve through the established image pipeline: Germany shows Berlin CSD 2019 by Lucas Werkmeister (CC BY 4.0); Mexico shows Mexico City Pride by Eduardo González (Pexels); Switzerland shows Lake Geneva by Manish Jain (Pexels). Preserve each record's metadata, alt text, visible attribution/license and independent source link. Genuine failed media collapses. The approved generated mock remains a design reference, never factual destination photography. The existing inventory in `.impeccable/review/places-magazine/design-contract.md` extends these real photos rather than copying conceptual imagery.

## Do's and Don'ts

- **Do** preserve directory hierarchy, URL state, search parent context, orphan groups, pagination, translation and destination routes.
- **Do** keep the complete initial country index available beneath editorial features; curated features do not replace it.
- **Do** retain independently operable photo credits and whole-tile country links.
- **Don't** turn this Places composition into a global Knowledge introduction requirement or replace existing tokens.
- **Don't** invent destination claims, ratings, data imports, safety assertions or factual images.

Implementation evidence: `src/pages/KnowledgePlaces.tsx`, `src/components/knowledge/KnowledgeHeader.tsx`, and `src/hooks/useKnowledgePlaces.ts`. Screen evidence: `.impeccable/review/hero-repro.png`, `.impeccable/review/places-magazine/desktop.png`, `mobile-viewport.png`, `mobile.png`, and `mobile-search.png`. At captured desktop size, hero occupies y303–770, yellow band y786–862, and continent/compact-directory row starts at y902. Phone evidence confirms natural stacking and search result hierarchy. Finish reviewer reported **ship** for resolution of the two initial density/lower-composition findings; this is a scoped disposition, not a blanket review of all new code. Tests and live deployment remain with the parent implementation workflow.
