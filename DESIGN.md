# Design System: Ambient Product Context

## Overview

This document extends the core [SUBWAY MAP design system](docs/design-system/README.md) with conventions for carrying a user's active context across discovery, management, and focused work. The ambient layer should feel present and useful without becoming a second global navigation system: show a concise summary first, reveal detail on demand, and recede inside the dedicated workspace.

The visual language remains paper, ink, and tonal washes. Ambient state does not introduce a new accent palette or elevation ladder. Meaning comes from hierarchy, position, copy, and icons before color.

## Layout

- Put cross-product context in a compact band between the global header and page content on desktop. Pin it with the shared header offset rather than a duplicated pixel value.
- On mobile, turn the same context into a floating dock above persistent bottom navigation. Respect safe-area insets and leave the underlying page legible.
- Expand contextual detail into a right-side sheet on desktop and a bottom sheet on mobile. Keep the compact bar as the stable entry point; do not expand substantial detail inline and push the page down.
- Reuse `PageContainer` gutters and caps for sticky workspace controls so navigation aligns with the content below it.
- Keep sticky control bands to one non-wrapping row. When labels do not fit, allow horizontal scrolling and hide only the scrollbar, never the content.
- Treat switchers as two distinct levels: broad workspace sections at the start of the row and presentation modes at the end. Preserve that visual separation instead of merging every destination into one undifferentiated tab list.
- Use responsive one-, two-, and three-column grids for persistent portfolios. Empty states occupy the same structural region as populated grids so the surface does not disappear when there is no data.

## Elevation & Depth

Ambient chrome uses tonal contrast and backdrop blur before added shadow. Sticky desktop bands sit on a nearly opaque background wash; mobile docks may invert to ink on paper for separation from content. Drawers and sheets use the existing overlay elevation only—do not invent a trip-specific shadow.

## Shapes

- Use the shared semantic radius tokens. Compact floating docks and controls use `rounded-element`; page-level sheets inherit the system's panel shape.
- Active switcher items are solid rectangular elements within a softly rounded group. Avoid pill styling for primary navigation unless the control is genuinely a chip or status badge.
- Use `rounded-full` only for true circular marks such as progress rings and status dots.

## Components

### Ambient context bar

- Lead with one recognizable icon, a truncating context title, and a short phase/status line. Keep the whole summary row actionable.
- Give the bar an explicit region label. The disclosure control exposes `aria-expanded` and names the sheet it controls.
- Keep dismissal separate from opening the context. Use an icon-only button with an accessible name and a full touch target.
- Defer detailed loading until the sheet opens. Inside the sheet, use compact progress, small numeric stats, prioritized attention items, one primary next action, and a quieter link to the full workspace.
- Hide ambient chrome on routes where it would duplicate the focused workspace or compete with administrative, account, checkout, authentication, or legal tasks.

### Contextual actions

- Use one action vocabulary across detail pages, cards, and compact rows. Variants may change density and emphasis, but not the interaction model.
- Labels describe the result in the user's current context: name the destination or active collection when known; switch to a confirmed-state label after completion.
- Pair icons with visible text. Icons reinforce intent but never carry the meaning alone.
- Truncate long contextual labels inside a bounded button rather than allowing them to distort a card or toolbar.
- Preserve the surrounding surface's click behavior deliberately: nested actions may stop propagation, but the action itself retains an accessible name, busy state, and disabled state.

### Workspace switchers

- Use URL-backed state for shareable, restorable sections and modes. Mark the active choice with `aria-current="page"`.
- Active items invert to ink/paper; inactive items use muted text and gain contrast on hover. This is navigation state, so do not use track colors as selection decoration.
- Pair each label with a consistent 16px line icon. Keep labels visible; icon-only navigation is not appropriate for peer workspace destinations.
- Section changes should preserve normal navigation history. Mode changes within the same workspace may replace the current history entry when they are presentation changes rather than new destinations.

### Focused workspaces

- Put the primary task for the active section directly in the page. Group secondary tools beneath a plain-language heading in accordions so capability remains discoverable without presenting a wall of peer tabs.
- Keep genuinely cross-cutting alerts above section-specific content. Keep preparation, collaboration, and memory content within the section where it is actionable.
- Lazy-load heavy secondary tools and use the branded track loader for suspense states.
- Adapt the default emphasis to temporal context, but always leave all peer sections and modes reachable through the explicit switchers.

### Context-aware editorial surfaces

- Reflect active context in the page title and lede before adding more chrome. Copy should explain how the current surface relates to the user's ongoing work.
- Place the primary planning or continuation surface before inspiration, maps, booking, and reference material. Utility sections may follow editorial discovery without interrupting its reading flow.
- Carry structured selections between surfaces through prefilled actions, then clear transient parameters after the action is resolved.

### Persistent portfolios

- Keep owned collections visible in their stable home instead of showing them only as transient recent activity.
- Align the collection title, count, browse action, and create action in one compact header. Use tabular numerals for counts and retain text labels beside action icons.
- Render loading skeletons in the same grid geometry as final cards. Give failures an inline retry and zero-data states a purposeful creation entry point.

### Knowledge singles

- Glossary articles, personality profiles, history entries, and awareness-day guides share paper/ink panels, existing hairlines and container radii, with no decorative shadows. Anton h1 scales from (32px) to (48px); section headings use the existing sans family. Shared panel gaps/padding are (12px/16px), increasing to (16px/24px) from (768px).
- Keep glossary title, introduction, and prose on one continuous reading surface, with supporting photographs and identity flags after prose. Align the desktop metadata rail with this surface; stack it below reading on phones. Keep glossary navigation inside the reading panel: unnumbered major-section tabs from (768px), current heading plus Contents on phones. Contents retains nested headings and anchor destinations. Chapter selection transfers keyboard focus to its destination; Escape returns focus to Contents. Explicit content-note wording and a support link carry sensitive-topic guidance on a neutral surface before prose.
- Keep glossary prose, figures, flags, and clinical modules in the main reading column through `readingTail`, avoiding gaps beneath short prose beside a taller sidebar; preserve the hanky-code ordering exception. Group facts, resources, aliases, sources, and provenance in one quiet metadata panel, after main reading on phones. Supporting photography remains modest and visibly credited (112px high on phones; 176px from 768px).
- Keep profile introduction and biography on the same reading surface. Place profile portraits beside names (80px; 112px from 768px), with plain wrapping metadata and the complete summary. Show public portrait credits below the image with the shared `ImageCredit` caption and original source link. Preserve milestones, competitions, similar personalities, and deduplicated related-by-tag panels. History opens with a plain date, title, and wrapping facts; tags accompany the story. Awareness-day introduction, dates, and memorial support share one surface.
- Stack content in document order on phones. From (1024px), a shared three-column masonry grid packs cards by measured content height. Reading surfaces span two columns; supporting cards span one, while charts and content collections use full-width rows. Cards retain intrinsic height; packing changes placement without inflating shorter cards. Small supporting modules can fill available slots, while charts and collections retain readable widths. Resize and mutation observers repack images, asynchronous content, and disclosure changes without fixed heights. Structural wrappers remain semantic, with mobile and no-JavaScript layouts retaining document flow. Missing prose/sidebar content must not reserve an empty column. Lower subject and related-collection panels become two equal columns from (768px); charts, tables, figures, and designated wide modules span their grid. Keep prose naturally sized and bounded to (72ch) where applied; self-hiding modules leave no empty panels.
- Knowledge singles now extend the approved colorful overview bento: pink introductions, paper reading/photo tiles, blue metadata/dates, yellow context and green sources, with track-ring ink on colors. Canonical section navigation precedes articles. Preserve native portraits, documentary media and credited context photos.
- Keep wrappers scoped to Knowledge singles. Preserve routes, anchors, published content, credits, localization, age gates, and safety behavior; indexes, comparison tools, and unrelated entities retain native layouts.

## Do's and Don'ts

### Do

- **Do** make ambient context compact, dismissible, and progressively disclosed.
- **Do** preserve the system's paper/ink hierarchy, semantic radii, touch targets, focus rings, and typography.
- **Do** use text, icons, and position together so state is understandable without color.
- **Do** let phase or current context improve defaults and wording while keeping navigation explicit.
- **Do** use localized, outcome-oriented labels that remain meaningful when read by assistive technology.

### Don't

- **Don't** duplicate ambient context inside its dedicated workspace.
- **Don't** turn every tool into a top-level tab or every status into persistent chrome.
- **Don't** wrap sticky navigation into multiple rows; scroll it horizontally or move lower-priority controls elsewhere.
- **Don't** introduce trip-specific colors, shadows, radius values, or loaders.
- **Don't** make a contextual action icon-only, color-only, or dependent on hover for explanation.

### Festivals integration conventions

- **Do** preserve the existing paper/ink subway world on festival discovery and detail surfaces; reuse shared typography, station marks, cards, controls, loaders, and semantic tokens.
- **Do** use shared Events/Festivals peer navigation with visible labels, line icons, ink/paper active state, and `aria-current="page"`.
- **Do** keep the phone masthead compact: headline-scale title, short introduction, and city-guide/event-submission links. Increase the title to display and hero scales only at wider breakpoints.
- **Do** keep search (`q`) and type (`type`) in the URL. Type counts follow search; type chips and month anchors scroll horizontally. Keep month anchors within the sticky control band rather than widening the page.
- **Do** lead with festivals running now, then start-month groups. Show eight cards per group initially, with a labelled expand/collapse action exposing `aria-expanded` and `aria-controls`; grow the card grid from one to four columns as space permits.
- **Do** show one brand card with its next edition: station identity, type, name, prominent dates, duration, place, and programme count. Keep save and trip actions independently operable above the sibling whole-card link.
- **Do** reuse the compact shared detail shell, fact strip, and programme timetable. Link to the edition's event page and full programme; retain trip, ticket, calendar, website, edition-history, city-guide, and city-event routes where available.
- **Don't** turn festival presentation into a separate visual identity or duplicate programme/detail components already shared with events.

### Knowledge section conventions

- **Do** treat Places `/knowledge/places` as the approved magazine-bento exception to the shared split photographic introduction: compact masthead/search, canonical peer row, pink lead beside ink/blue features, yellow city links, then continent controls and complete directory. Reuse existing Anton/DM Sans, track tokens, semantic radii and credited country photography; keep phone reading order and full directory behavior. Surface composition and runtime provenance live in the Places surface brief under `.impeccable/surfaces/`.
- **Do** extend the existing paper/ink SUBWAY MAP identity with shared `PageIntro`, `PageContainer`, Transit icons, semantic radii, and focus treatments. Knowledge adds no palette or visual world. All nine canonical sections use `KnowledgeSectionIntro` and `KnowledgePhoto`: Anton h1, lede, primary/secondary actions, equal desktop columns, 4:3 photography, and linear phone reading order. Twenty top-level locally hosted editorial WebPs retain source credits, provenance, descriptive alt text, and deliberate crops; pre-existing Sex & relationships topic assets remain intact. This scoped photographic direction does not change imagery rules for other surfaces.
- **Do** use `/tags` as the Knowledge landing page: a split photographic introduction with labelled search, followed by nine equal, unboxed photographic section entries in one column, two at `sm`, and three at `lg`. Each entry carries a 4:3 image, Anton heading, arrow, short description, and linked credit. Use whitespace rather than card surfaces, borders, shadows, or circular icon marks.
- **Do** use compact peer navigation inside sections: a Knowledge return link, one horizontally scrolling row of labelled 16px icons, and a page-specific h1. Reveal the active peer within the scroller on section changes and resize, reserving matching edge-fade/focus padding and reveal insets (32px mobile; 56px from medium widths). Active links invert ink/paper and expose `aria-current="page"`; keep 44px minimum targets and visible keyboard focus.
- **Do** retain canonical section destinations: Identity `/knowledge/identity`; Sex & relationships `/tags/sex-relationships`; Health `/tags/health`; Culture & community `/knowledge/culture-community`; Personalities `/personalities`; History `/history`; Awareness days `/days`; Rights & society `/knowledge/rights-society`; Safety & support `/knowledge/safety-support`. Country rights remains `/tags/rights-by-country` within Rights & society.
- **Do** derive reader sections from `KNOWLEDGE_SECTIONS`, projecting existing category slugs without renaming or reparenting stored taxonomy. The category rail groups these categories beneath semantic section disclosures, opens the current group, and retains `/tags/c/:slug` category destinations and search filters.
- **Do** assign each topic to its primary category's section, falling back to its first category when needed. Browse topics as alphabetized linked rows grouped by primary category, with every eligible result visible and no preview limit or disclosure. Give each subject a photographic header, count, optional description, and jump anchor; retain search/group filters and counted jump navigation; retain `/tags/:slug` article URLs, aliases, entity redirects, and section-aware breadcrumbs.
- **Do** expose only eligible active article-role topics, excluding restoration-review entries, utilities, and person/place entities from topic lists. Preserve adult affirmation and existing category-based age gates; related guides and support links remain useful when published topic lists are empty.
- **Do** keep query state independent and URL-backed. Existing `/tags` browse parameters select the established searchable index; ordinary topic lists use `q` and `topic`. Embedded personality topics use `topic_q` and `topic_group` so directory search and profession filters retain their own meaning. Updating one control preserves unrelated parameters and replaces presentation-state history.
- **Do** keep topic search and group labels visible, announce result counts, and provide the shared track loader, inline retry, and distinct empty/no-match copy. The four reading-led editorial section pages lead with the shared photographic introduction and direct help/country actions where relevant, then a featured read, three next reads, three subject groups, the complete searchable topic index, and related services. Columns become a linear reading flow on phones; curated suggestions do not replace the complete index or change topic ownership.
- **Do** retain native destination tools beneath the shared introduction. Health keeps testing, chemsex, topics, and support; Personalities keeps directory filters, era browsing, and contribution controls; History keeps its timeline, filters, and On This Day; Awareness days keeps upcoming dates, month-grouped calendar, and regional dates. These pages use local section links. Sex & relationships keeps glossary search, its seven-topic sticky rail and existing topic images, with the complete searchable topic index permanently visible.
- **Do** use the intimate photograph of two adults embracing on a bed for Sex & relationships. Preserve the older relationships asset and existing topic imagery; photograph selection never changes age gates.
- **Do** keep new editorial copy behind translation keys with honest English fallbacks until translations exist; locale-aware links do not imply translated prose.
- **Don't** create duplicate article routes or promote operational venue/travel facets into public articles merely because their categories participate in reader navigation.

### Ownership and registration guide

- Keep this Read surface warm and everyday: a quiet paper canvas, honey account station, candid café and game-night photography. Preserve the subway geometry without adding Pride-parade imagery.
- Show one shared member-account start branching into claim and registration routes, with visible numbered steps, review expectations and credited photographs.
- Guest actions enter existing sign-in/sign-up with locale-aware return destinations. Signed-in members continue directly to listings or submission forms.
