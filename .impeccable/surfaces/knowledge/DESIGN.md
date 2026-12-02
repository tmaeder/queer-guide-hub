---
name: queer.guide Knowledge
description: Local extension of the existing paper and ink subway system.
---

# Design System: Knowledge

## Overview

**Creative North Star: "SUBWAY MAP"**

Knowledge provides nine reader sections over the incumbent taxonomy. Search and descriptive landing cards lead into focused sections with compact peer navigation and page-specific headings. The four editorial sections add supplied photography and curated starting points within the existing Anton / DM Sans paper-and-ink identity.

**Key Characteristics:**

- Nine canonical destinations with localized labels and shared Transit icons.
- Descriptive landing cards; horizontally scrolling compact peer navigation with the active link revealed.
- Photographic introductions, curated reading, and a complete searchable topic index on the four editorial sections.
- Preserved article/category URLs, primary-category topic ownership, public eligibility, age gates, and destination tools.

This scoped extension inherits the root `DESIGN.md`, `PRODUCT.md`, and `docs/design-system/README.md`. It records the existing visual world; no new world, comp, or seed was rolled. Sources include `KnowledgeHeader.tsx`, `KnowledgeSection.tsx`, `knowledgeEditorial.ts`, `knowledgeSections.ts`, `KnowledgeTopics.tsx`, and the existing destination pages. The editorial scope is `/knowledge/identity`, `/knowledge/culture-community`, `/knowledge/rights-society`, and `/knowledge/safety-support`.

## Colors

Use existing background, foreground, muted, muted-foreground, card, and hairline semantic tokens. Active peer links invert ink and paper; inactive links gain a muted wash and foreground text on hover. Full-colour editorial photographs do not become new interface accents. The global Knowledge intent retains the established glossary track.

## Typography

Inherit Anton display and DM Sans body typography and the established scale from `src/index.css`. Each page owns one h1; Knowledge is the return link on focused sections, not a repeated heading above the page title. Intro titles use display scale, growing to hero at medium widths. The photographic editorial lede uses title scale, growing to headline; section headlines use the existing display font, while reading links and subject headings use bold body typography. Keep reading widths bounded by the shared reading cap.

## Layout

Use `PageContainer` for shared gutters, page cap, and vertical rhythm. The landing offers search followed by nine descriptive section cards in one column, two at small widths, and three at large widths.

Focused sections place the Knowledge return link and compact peer navigation before the page introduction. Peer navigation is one non-wrapping horizontally scrolling row with a hairline divider, 44px minimum targets, and 16px icons. On section changes and resize, reveal the active link within the scroller without moving the page vertically.

The four editorial introductions pair text and actions with a 4:3 photograph in two equal columns at large widths. Below, a featured photographic read sits beside three next reads. Three subject groups form a tonal panel, followed by the complete existing searchable topic index and a related-services panel. Major blocks use the existing generous spacing rhythm; phones read linearly, and subject groups become three columns at medium widths. Preserve this reading order rather than hiding the index behind curated selections.

## Elevation & Depth

The compact header and editorial reading layout add no shadow or overlay. Hierarchy comes from whitespace, type, hairlines, photography, and tonal panels. Landing cards retain the established soft elevation.

## Shapes

Reuse shared element, container, and panel radii. Compact peer links use element corners, photographs and reading rows use container corners, and subject/service panels use panel corners. Circular icon marks belong to the landing cards; peer navigation remains compact rectangular controls.

## Components

### KnowledgeHeader

`KNOWLEDGE_SECTIONS` supplies nine canonical peers: Identity `/knowledge/identity`; Sex & relationships `/tags/sex-relationships`; Health `/tags/health`; Culture & community `/knowledge/culture-community`; Personalities `/personalities`; History `/history`; Awareness days `/days`; Rights & society `/knowledge/rights-society`; Safety & support `/knowledge/safety-support`. Country rights remains `/tags/rights-by-country` within Rights & society.

`LocalizedLink` supplies locale-aware routes. Active peers expose `aria-current="page"`; the nav has a localized accessible label. Focus uses a foreground outline with visible offset. The header accepts a page title/lede or custom introduction and does not require successful topic fetching to expose peer navigation. Existing directories retain their own search, filters, contribution controls, and loading/failure behavior.

### Editorial introduction and reading

Safety's primary introduction action opens `/help`; Rights opens `/tags/rights-by-country`. Identity and Culture link to the reading section. Every editorial page also links directly to its complete topic index, preserving current query parameters in same-page links.

Editorial content comes from `knowledgeEditorial.ts`: one featured read, three next reads, and three subject groups per page. Group and service links retain 44px minimum targets, visible focus, and deliberate navigation styling rather than inheriting the global inline-prose link reset. Related services follow the index. Cross-section suggestions, including family links on Rights, do not reassign taxonomy ownership.

### Editorial photography

Eight locally hosted WebPs live at the top level of `public/images/knowledge`. `credits.json` and per-asset provenance sidecars retain original filenames and source links. Use the shared Image and ImageCredit components, 4:3 frames, responsive sizes, visible linked credits, and descriptive alt text. Hero photos have priority; feature photos use cover behavior. Preserve deliberate focal crops, especially Safety's couch photograph at `50% 12%` so faces remain visible. Describe visible scenes without inferring models' identities or medical/legal circumstances. This direction applies to the four editorial sections, not pre-existing Sex & relationships assets.

### Complete topic index and language

Retain `KnowledgeTopics`, canonical `/tags/:slug` articles, `/tags/c/:slug` categories, aliases, entity redirects, and category-based age gates. Eligible active article-role topics belong to their primary category section, falling back to their first category; restoration-review entries, utilities, and person/place entities remain excluded. Keep alphabetized topic rows, visible search/group labels, announced result counts, track loading, inline retry, and distinct empty/no-match copy.

Query state remains URL-backed: ordinary topics use `q` / `topic`; embedded personality topics use `topic_q` / `topic_group` independently of directory controls. Preserve unrelated parameters and existing `/tags` browse modes. New editorial strings use translation keys with English fallbacks; translations remain an editorial task, and locale-aware links must not be described as translated prose.

## Do's and Don'ts

### Do

- Do retain PageContainer alignment, semantic tokens, 44px targets, visible focus, and aria-current.
- Do retain canonical destinations, article/category URLs, aliases, entity redirects, locale routing, and age gates.
- Do keep the active peer visible and give each focused page its own h1.
- Do keep curated reading before the complete topic index and related services after it.
- Do preserve linked photographic credits, provenance, descriptive alt text, and deliberate focal crops.
- Do preserve established browse parameters and each destination's tools and filters.
- Do identify new editorial prose as English fallback copy until translations exist.

### Don't

- Don't introduce a competing visual identity, palette, font scale, radius, or elevation system.
- Don't wrap compact peer navigation or hide the active destination off-screen.
- Don't rename or reparent stored taxonomy for reader navigation.
- Don't replace the full searchable index with curated recommendations.
- Don't duplicate article routes, promote utility facets into public articles, or couple embedded topic search to directory filters.
- Don't infer pictured people's identities or circumstances, or extend this photographic change to pre-existing Sex & relationships assets.
