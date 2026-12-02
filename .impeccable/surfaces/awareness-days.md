---
name: queer.guide Awareness days
description: Regional calendar and source-backed guides connecting meaning with community activity.
---

# Surface brief: Awareness days

Read surface covering `/days` and `/days/:slug`. Extend the existing paper/ink, subway-inspired world. Authority remains `PRODUCT.md`, root `DESIGN.md`, `docs/design-system/README.md` and approved `docs/plans/2026-12-02-days-redesign-design.md`. This brief records local composition, not a new identity or global token system.

## Reading sequence

Calendar opens with the shared Knowledge header and a regional-date explanation. “Next up” shows the first three current/upcoming records, followed by twelve month jump labels and the complete month-grouped calendar. Empty months have text labels rather than dead links. Regional occurrences appear in their own months, once per observance per month; each row shows only that month's relevant regional dates. Month groups sort chronologically, then by day and name.

Date-led rows retain visible summaries, localized dates and years. Awareness months omit the day numeral. Featured rows show linked-event counts only when positive; absence of events never defines an observance's value. The calendar ends with history, events and event-submission links.

Guides lead with name, database summary, meaning/history and optional founding milestone before events. A date sidebar lists country-specific occurrences; related reading includes the linked glossary term when supplied, history, community organisations and return to calendar. Source links sit beside the explanatory reading, open separately and announce the new tab. Shared database summaries, body paragraphs and source records provide one editorial source for calendar, guides and metadata; maintain sourced descriptions rather than inventing client-side background text.

## Existing components and layout

Use `PageContainer`, `KnowledgeHeader`, `LocalizedLink`, existing semantic typography/radii, paper/ink contrast and tonal containers. Knowledge includes Awareness days beside Terms, Personalities, History and Rights by country. Existing navigation configuration carries discovery into header, footer and mobile navigation; internal links preserve locale.

Next-up rows stack until the existing extra-large three-column breakpoint. Month headings become a separate desktop column; guides use a two-to-one reading/sidebar layout on large screens and stack on mobile. Body copy respects `max-w-reading`. Keep semantic headings, labelled navigation, visible focus, 44px controls and anchor scroll clearance.

Events retain the native `EventCard`, map, country grouping, sign-in notices, prior-year listings, news and past-years modules. Browser review resolved two integration findings: event grids need explicit `min-w-0 grid-cols-1` before their two/three-column breakpoints to contain native cards; navigation/card links must retain the existing prose-reset opt-out so global reading styles do not alter their sizing or layout. Preserve these fixes when reusing the patterns.

## States, tone and privacy

Keep loading, failed requests, missing guides, missing dates and empty event listings distinct. Calendar failure offers retry; guide sections retain honest fallbacks. Empty events invite submission without diminishing the meaning/history content.

Memorial records use remembrance language, suppress countdown and celebratory treatment, and offer the existing support route. Coming out remains a personal choice; participation copy must respect safety and privacy. Preserve authentication and criminalisation filtering, gated-event counts and existing event visibility rules across maps and lists. Browsing or following calendar links does not publish participation or imply identity disclosure.

## Implementation evidence

Primary sources: `src/pages/Observances.tsx`, `src/pages/ObservanceDetail.tsx`, `src/components/knowledge/KnowledgeHeader.tsx`, `src/lib/observanceView.ts`. Validation and deployment belong to the parent implementation workflow; this documentation records the completed local surface and reviewer-reported browser fixes.
