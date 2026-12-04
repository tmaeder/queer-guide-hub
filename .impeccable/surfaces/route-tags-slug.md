---
version: 1
slug: "route-tags-slug"
primary_target: "route:/tags/:slug"
related_targets: ["route:/personalities/:slug","route:/history/:slug","route:/days/:slug"]
---

# Surface brief: Knowledge singles

Read mode within existing SUBWAY MAP identity. Authority: root DESIGN.md and approved docs/plans/2026-12-03-knowledge-bento-design.md.

Shared paper/ink panels use 12px gaps and 16px padding, increasing to 16px/24px from 768px. Anton h1 scales from 32px to 48px; section headings use existing sans typography. From 1024px, shared measured masonry packs all article, sidebar, and lower modules into three columns. Reading surfaces span two columns; supporting cards span one, while charts and content collections use full-width rows. Cards retain intrinsic height; packing changes placement without inflating shorter cards. Small supporting modules can fill available slots, while charts and collections retain readable widths. Height, width, and asynchronous content changes trigger repacking. Mobile and no-JavaScript fallbacks retain document flow and semantic order. Lower peer modules become two columns from 768px, with designated charts and wide content spanning their grid.

Glossary title, introduction, and prose share one continuous reading surface. Supporting photography and identity flags follow prose, with metadata alongside the surface on desktop and after main reading on phones. Glossary navigation sits inside the reading panel: desktop major-section tabs, mobile current heading plus Contents, with nested anchor destinations retained in the menu. Chapter selection transfers focus to its destination; Escape preserves return focus to Contents. Neutral content notes keep explicit wording and support before prose. Figures, flags, and clinical modules follow prose within the main reading column through readingTail, avoiding sidebar-height gaps; hanky-code clinical ordering remains intact. Facts, resources, aliases, sources, and provenance share one metadata panel after main reading on phones. Supporting photography retains visible credit and modest height (112px mobile; 176px from 768px).

Profiles join introduction and biography in one reading surface, pairing portrait and name (80px portrait; 112px from 768px), plain wrapping metadata, and a complete summary. Preserve milestones, competitions, similar personalities, and deduplicated related-by-tag discovery. History uses plain date/title and wrapping facts, with tags accompanying the story. Awareness-day introduction, dates, and memorial support form one surface.

Preserve published text, credits, sources, locale routes, anchors, gates, and module-owned empty states. Calendars, indexes, standalone comparisons, and unrelated entities keep native layouts.

Implementation evidence: SinglePage.tsx, RouteStrip.tsx, EntityDetailLayout.tsx, EntityDetailScroll.tsx, TagDetail.tsx, PersonalityDetail.parts.tsx, MilestoneDetail.parts.tsx, ObservanceDetail.tsx, and scoped Knowledge rules in src/index.css.
