---
name: queer.guide Knowledge
description: Local extension of the existing paper and ink subway system.
---

# Design System: Knowledge

## Overview

**Creative North Star: "SUBWAY MAP"**

Knowledge provides nine reader sections over the incumbent taxonomy plus Places. The `/tags` overview uses the user-approved colorful topic-article bento, with a pink introduction, blue search tile, paper photo tile and ten photographic section panels. Focused sections retain compact peer navigation, photographic introductions and page-specific headings; the four reading-led editorial sections retain curated starting points within the existing Anton / DM Sans identity.

**Key Characteristics:**

- Ten current overview destinations with localized labels and shared Transit icons.
- Colorful photographic overview panels; horizontally scrolling compact peer navigation with the active link revealed.
- Shared photographic introductions across all nine sections; photographic subject headers and every eligible article link visible; curated reading on four editorial sections and preserved native tools on specialized pages.
- Preserved article/category URLs, primary-category topic ownership, public eligibility, age gates, and destination tools.

This scoped extension inherits the root `DESIGN.md`, `PRODUCT.md`, and `docs/design-system/README.md`. It records the existing visual world; no new world, comp, or seed was rolled. Sources include `KnowledgeHeader.tsx`, `KnowledgeSectionIntro.tsx`, `KnowledgeSection.tsx`, `knowledgeEditorial.ts`, `knowledgeSections.ts`, `KnowledgeTopics.tsx`, and the existing destination pages. The introduction scope covers all nine canonical sections. Reading-led editorial composition remains specific to Identity, Culture & community, Rights & society, and Safety & support; specialized pages retain their native content and tools.

## Colors

Use existing background, foreground, muted, muted-foreground, card, and hairline semantic tokens. Active peer links invert ink and paper; inactive links gain a muted wash and foreground text on hover. Full-colour editorial photographs do not become new interface accents. The global Knowledge intent retains the established glossary track.

## Typography

Inherit Anton display and DM Sans body typography and the established scale from `src/index.css`. Each page owns one h1; Knowledge is the return link on focused sections, not a repeated heading above the page title. Intro titles use headline scale on phones, display from small widths and hero from medium widths, with word wrapping for narrow viewports. The photographic editorial lede uses title scale, growing to headline; section and subject headings use Anton; article links use bold DM Sans body typography. Keep reading widths bounded by the shared reading cap.

## Layout

Use `PageContainer` for shared gutters, page cap, and vertical rhythm. The landing pairs a pink introduction and separate blue labelled search tile with a paper photo tile. Search precedes the photograph in phone reading order. Ten colorful section panels follow in one column on phones, two on tablets and alternating two/three-column rows on desktop. Panels use the existing track pink, blue, yellow and green with track-ring ink, shared panel radius, 16px gaps and 16px padding increasing to 32px from medium widths. Keep 4:3 images, Anton headings, arrows, full descriptions and separate linked credits. Section navigation and legacy search/bookmark routes remain authoritative.

Focused sections place the Knowledge return link and compact peer navigation before the page introduction. Peer navigation is one non-wrapping horizontally scrolling row in a paper panel, 44px minimum targets, and 16px icons. On section changes and resize, reveal the active link within the scroller without moving the page vertically. Reserve matching scroll padding and reveal insets (32px on phones; 56px from medium widths) for the global edge fade and focus outline.

All nine introductions use `KnowledgeSectionIntro`: page-specific Anton h1, lede, primary and secondary actions, and a `KnowledgePhoto` in a 4:3 frame. Pink text and paper photo tiles occupy seven and five columns at large widths and linear reading order on phones. Optional search sits in a separate blue tile before the photograph on phones. Text tiles stretch to the neighboring photo height; imagery retains its natural 4:3 frame. Specialized pages follow with local section links, preserving their tools; Sex & relationships retains its seven-topic sticky rail. On the four reading-led editorial pages, a featured photographic read sits beside three next reads. Three subject groups form separate yellow, green and blue panels, followed by the complete existing searchable topic index and a related-services panel. Major blocks use the existing generous spacing rhythm; phones read linearly, and subject groups become three columns at medium widths. Preserve this reading order rather than hiding the index behind curated selections.

## Elevation & Depth

The compact header and editorial reading layout add no shadow or overlay. Hierarchy comes from whitespace, type, hairlines, photography, and tonal panels. Overview and section panels use the topic-article color palette without shadows. Search/filter panels are blue, local navigation yellow and related services green, with track-ring ink and visible ink focus outlines. Complete subject lists sit inside paper panels; individual article rows remain unboxed.

## Shapes

Reuse shared element, container, and panel radii. Compact peer links use element corners, photographs use container corners, article links use element corners, and filter/subject/service panels use panel corners. Overview entries have no circular icon marks; peer navigation remains compact rectangular controls.

## Components

### KnowledgeHeader

`KNOWLEDGE_SECTIONS` supplies ten canonical peers: Places `/knowledge/places`; Identity `/knowledge/identity`; Sex & relationships `/tags/sex-relationships`; Health `/tags/health`; Culture & community `/knowledge/culture-community`; Personalities `/personalities`; History `/history`; Awareness days `/days`; Rights & society `/knowledge/rights-society`; Safety & support `/knowledge/safety-support`. Country rights remains `/tags/rights-by-country` within Rights & society. Colored overview panels use ink focus outlines so keyboard focus stays visible on pink, blue, yellow and green.

`LocalizedLink` supplies locale-aware routes. Active peers expose `aria-current="page"`; the nav has a localized accessible label. Focus uses a foreground outline with visible offset. The header accepts a page title/lede or custom introduction and does not require successful topic fetching to expose peer navigation. Existing directories retain their own search, filters, contribution controls, and loading/failure behavior.

### Editorial introduction and reading

Safety's primary introduction action opens `/help`; Rights opens `/tags/rights-by-country`. Identity and Culture link to the reading section. Each introduction links to its native starting point and a secondary destination: the complete topic index where present, or related guides on Awareness days. Same-page introduction and local section links preserve current query parameters. Health, Personalities, History, and Awareness days use `KnowledgeSectionLinks` for local wayfinding.

Editorial content comes from `knowledgeEditorial.ts`: one featured read, three next reads, and three subject groups per page. Group and service links retain 44px minimum targets, visible focus, and deliberate navigation styling rather than inheriting the global inline-prose link reset. Related services follow the index. Cross-section suggestions, including family links on Rights, do not reassign taxonomy ownership.

### Editorial photography

Twenty locally hosted editorial WebPs live at the top level of `public/images/knowledge`. `credits.json` and per-asset provenance sidecars retain original filenames and source links. Use `KnowledgePhoto`, wrapping the shared Image and ImageCredit components, 4:3 frames, responsive sizes, visible linked credits, and descriptive alt text. Hero photos have priority; feature photos use cover behavior. Preserve deliberate focal crops, especially Safety's couch photograph at `50% 12%` so faces remain visible. Describe visible scenes without inferring models' identities or medical/legal circumstances. Seven additions to the previous thirteen assets provide six reusable subject photographs and `relationships-intimacy.webp`. Sex & relationships uses the latter, showing two adults embracing on a bed; `relationships.webp` remains in the asset library. Category-to-photo mappings reuse the six subject photographs or existing editorial assets, falling back to the section hero. This count excludes the pre-existing `public/images/knowledge/sex/` subfolder, whose topic imagery remains intact. Supplied photography now covers all nine canonical introductions.

### Specialized destination tools

Shared introductions and local wayfinding must preserve native tasks. Health retains sexual-health/testing, chemsex, health topics, and support resources. Personalities retains directory search, profession and other filters, era browsing, contribution controls, and existing loading/failure behavior. History retains its dated timeline, filters, and On This Day content. Awareness days retains its upcoming dates, month-grouped calendar, regional dates, and related guides. Sex & relationships retains glossary search, seven-topic sticky navigation, topic imagery, and its complete searchable topic index permanently visible in the reading flow rather than collapsed behind a disclosure.

### Complete topic index and language

Retain `KnowledgeTopics`, canonical `/tags/:slug` articles, `/tags/c/:slug` categories, aliases, entity redirects, and category-based age gates. Eligible active article-role topics belong to their primary category section, falling back to their first category; restoration-review entries, utilities, and person/place entities remain excluded. Browse topics groups results by primary category. Each subject starts with an Anton heading, count, optional description, and credited 4:3 photograph. At large widths a 16rem subject column sits beside the list; small screens stack subject text and photograph before the list; from small widths text and photograph sit alongside each other. Article links form two columns from medium widths, retain summaries when present, and use hairline row separators. Every eligible result is displayed alphabetically within its group: no eight-item preview, collapse, or show-more control. Search and topic-group filters remain visible in a tonal panel, with an announced result count and clear-filters action. Multiple groups expose counted jump links; each group has a stable anchor and scroll offset. Retain track loading, inline retry, and distinct empty/no-match copy.

Query state remains URL-backed: ordinary topics use `q` / `topic`; embedded personality topics use `topic_q` / `topic_group` independently of directory controls. Preserve unrelated parameters and existing `/tags` browse modes. New editorial strings use translation keys with English fallbacks; translations remain an editorial task, and locale-aware links must not be described as translated prose.

## Do's and Don'ts

### Do

- Do retain PageContainer alignment, semantic tokens, 44px targets, visible focus, and aria-current.
- Do retain canonical destinations, article/category URLs, aliases, entity redirects, locale routing, and age gates.
- Do keep the active peer visible and give each focused page its own h1.
- Do keep curated reading before the complete topic index and related services after it.
- Do show every eligible article link alphabetically within its photographic subject group; preserve filters and counted jump navigation.
- Do preserve linked photographic credits, provenance, descriptive alt text, and deliberate focal crops.
- Do preserve established browse parameters and each destination's tools and filters. Keep Sex & relationships’ complete topic index permanently visible.
- Do identify new editorial prose as English fallback copy until translations exist.

### Don't

- Don't introduce a competing visual identity, palette, font scale, radius, or elevation system.
- Don't wrap compact peer navigation or hide the active destination off-screen.
- Don't rename or reparent stored taxonomy for reader navigation.
- Don't replace the full searchable index with curated recommendations, preview limits, or collapsed article lists.
- Don't duplicate article routes, promote utility facets into public articles, or couple embedded topic search to directory filters.
- Don't infer pictured people's identities or circumstances or replace pre-existing Sex & relationships topic assets with the shared hero imagery.

## Section overview bento extension — 2026-12-04

All ten destinations, including Places, share peer navigation before their introduction. Specialized pages retain native tools within the same colored/paper panel rhythm: Health keeps clinical diagrams and sources; Sex keeps its sticky subject rail; Personalities keeps directory controls; History keeps filters and timeline; Awareness days keeps calendar rows and month anchors. Places retains its approved magazine photography and directory, with pink introduction and blue search. Photography, credits, taxonomy, query state and age gates remain unchanged.

## Category and subcategory bento extension — 2026-12-04

Every canonical `/tags/c/:categorySlug` uses the same pink introduction and credited paper photo tile as section overviews. A yellow category-navigation panel returns to the parent category, or the owning section for a top-level category; peer navigation remains above the introduction. Parent links retain glossary filter parameters. Starting points pair a paper featured read with blue next reads. Child subject panels cycle yellow, green and blue, each using its reviewed category photograph, existing source/license links and three eligible article previews. The full native result list remains below; previews do not replace it. Blue search disclosures contain controls without viewport bleed or additional stickiness. Grid/list/chips/graph, pagination, aliases, age affirmation and all publication/taxonomy rules remain unchanged. Narrow headings wrap; controls use native theme surfaces on colored panels.

## Knowledge article bento extension — 2026-12-04

Glossary, personality, milestone and awareness-day articles share compact canonical peer navigation before their native article introduction. Pink introduction panels, paper reading/photo tiles, blue metadata/date panels, yellow change/context panels and green sources extend the approved overview palette. Long prose remains on paper. Existing portraits and documentary history images retain their native provenance, restrained sizing and missing-image behavior. Glossary entries without dedicated media or identity flags use their reviewed category photograph as contextual imagery; awareness-day guides use the existing section photograph. No imagery asserts a pictured person's identity or substitutes for historical evidence.

Native article contents, anchors, chronology, clinical figures, memorial support, source links, native filters and age gates remain authoritative. Colored surfaces use track-ring ink, including captions, focus and secondary labels. Missing biography portraits use ink initials on ink-tinted fill; action hover uses that same tint. Native profile reports/share/edit actions and all publication/evidence rules remain unchanged.


## Specialist reference consistency — 2026-12-04

Country-rights, trans-rights, legal sources/methodology, STI and drug-interaction guides use the same compact Knowledge peers and pink introduction/paper media layout. Native legal-source photographs and clinical media retain their credits; country-rights, trans-rights and interaction introductions use reviewed contextual section photography. Maps, country filters, reference tables, medical warnings, attribution and section anchors remain authoritative. The interaction reference owns its descriptive h1. Country-rights fragment restoration waits for the country fetch before starting its bounded target/settling timer. The shared introduction requires either a reviewed photograph or native credited media.

Published-route HTTP coverage is separate from browser layout coverage: sitemap checks establish status/canonical health; the browser matrix covers every section and category, specialist tools, credited lead media, introduction anchors and 320px/desktop reflow. Missing documentary history images and biography portraits keep honest native empty states; generic stock imagery must not impersonate evidence.

Filtered glossary results retain URL-backed search, view modes and taxonomy rail within the same compact peer navigation, pink introduction, credited library photo and blue filter panel. Their all-topics anchor keeps active query parameters.

Health reference introductions link back to Health while their data is pending (and on the STI error view). In-page chart actions appear only when their target sections exist. Layout checks wait for the ready-state action, then verify every fragment destination.
