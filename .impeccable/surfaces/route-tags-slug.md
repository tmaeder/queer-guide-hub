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

## Topic editorial update — 4 December 2026

User approved an editorial topic layout, then explicitly requested matching the live News bento. `/tags/:slug` now selects the editorial variant of SinglePage. Pink introduction tiles use Anton headings scaling 40–72px, full definitions and follow/share actions. Curated credited photographs occupy separate clipped 4:3 paper tiles alongside introductions from 1024px, below them on phones. Other topics keep text-led openings or published identity flags; no automatic category-photo fallback.

Reading stays continuous on paper with 68ch maximum measure. Desktop uses a stable two-to-one reading/context grid, without measured masonry; supporting yellow topic/alias and blue resource/usage tiles stack after reading on phones. Green evidence tiles follow reading and clinical modules, before related topics/content. All tiles use the News panel radius, 16px gaps, 16px padding on phones, 24px from 640px and 32px from 768px. Topic pages remove the extra outer phone gutter inside the shared island frame, preserving at least viewport minus 64px for article text. Definition-only pages retain compact navigation and context without reserving an empty article column. Existing gates, source types, provenance, translations, anchors and chapter focus behavior remain. Other Knowledge singles keep the earlier composition above.

QG library media refinement: 74 individually reviewed destinations use 58 unique stills and 16 silent clips, each with source credit and local optimized derivatives. Stills preserve original framing with object-contain and a 32rem height ceiling; clips use responsive bento crops. Muted autoplay loops with playsInline and no player UI; reduced-motion preference shows still posters. Media mounts only inside the existing topic gates. Preserve the previously selected cuffs photograph on Kink/BDSM/Bondage and existing fallbacks for unmatched topics. Static STI guide uses its own condom photograph. Section tiles keep their existing assets.

Latest user direction: videos act as illustrations, autoplay silently without player UI, and fill the responsive bento. Use muted autoplay loops, playsInline, reviewed object-cover crops and a flexible desktop stage that follows the adjacent introduction height; phones retain a 4:3 stage. Reduced-motion preference replaces clips with their still posters. Video credits overlay the lower edge; no white caption strip.

Latest refinement: video fills the complete tile, including its bottom edge. Retain a compact overlaid source credit. Encode again from original footage at up to 1920px with H.264 CRF20 and high-quality posters; preserve silent autoplay, crop positions and reduced-motion behaviour.

High-quality clips and posters use content-hashed filenames. Retain the previous derivatives at their original paths for cached clients; list these retained files in the source-credit manifest.
