---
version: 1
slug: "route-tags-slug"
primary_target: "route:/tags/:slug"
related_targets: ["route:/personalities/:slug","route:/history/:slug","route:/days/:slug"]
---

# Surface brief: Knowledge singles

Read mode within existing SUBWAY MAP identity. Authority: root DESIGN.md and approved docs/plans/2026-12-03-knowledge-bento-design.md.

Compact title/definition opening pairs with contextual photograph or identity flags when available. Prose precedes glossary facts, resources, aliases, and other rail metadata on phones; sensitive-topic safety notes stay in the header. Reading and rail panels precede subject modules and onward collections. One unnumbered navigator preserves anchors; mobile follows document order. Lead becomes two-to-one at 1024px; modules and related collections become peer columns at 768px, with charts and designated wide modules spanning the grid. Explicit minimum-zero reading tracks contain intrinsic content.

Below 768px, scoped bento openings use 16px padding, 12px opening/media/action spacing, 8px reading-stack gaps, 80 × 64px photographs, 80px-wide flags with intrinsic 48px height, and 64 × 64px profile portraits. Keep labels and credits visible. Desktop styling remains unchanged; relocated metadata can shorten headers.

Personality discovery retains milestones, competitions, similar personalities, and deduplicated related-by-tag results. History and awareness-day details share panel grammar; calendars, indexes, and standalone comparisons keep native task layouts. Preserve published text, sources, credits, locale routes, gates, and module-owned empty states.

Implementation evidence: SinglePage.tsx, EntityDetailLayout.tsx, EntityDetailScroll.tsx, TagDetail.tsx, PersonalityDetail.tsx, PersonalityDetail.parts.tsx, ObservanceDetail.tsx, and Knowledge rules at end of src/index.css.
