# Knowledge sections

Approved by the user on 2026-12-02 after the live taxonomy audit.

## Reader structure

Replace the Terms navigation item with nine sections: Identity, Sex & relationships,
Health, Culture & community, Personalities, History, Awareness days, Rights & society,
and Safety & support. `/tags` becomes the Knowledge landing page.

Keep the existing Sex, Health, personalities, history, awareness-day and country-rights
destinations. Add dedicated identity, culture, safety and broader rights section pages.
Country rights remains a destination within Rights & society.

## Content organization

Use one explicit section mapping over the existing primary category assignments.
Identity retains its children. Sex combines Sex & Kink with Relationships & Family.
Health retains its children. Culture receives culture categories, religion, theory,
and educational scene content. History receives historical concepts and milestones.
Rights receives legal rights, activism, work and education. Safety receives consent,
violence, digital/travel safety and support content.

Keep operational venue and travel facets usable by their existing consumers. Preserve
the stored taxonomy: changing its parent names would also change age gates, tagging,
search facets and operational tools. The public section mapping is the reader-facing
hierarchy, with every current category explicitly accounted for and every article
assigned to exactly one section through its primary category.

## Compatibility and publishing

Preserve all `/tags/:slug` topic URLs, category URLs, query filters, aliases, canonical
entity redirects and age gates. Existing bookmarks with search/filter parameters remain
usable. Topic breadcrumbs identify the new section. Search and subsection browsing link
to existing article pages rather than creating duplicate articles.

Publish only article-role entries already eligible for public browsing. Do not promote
utility tags or source-review failures automatically. Editorial priorities identified by
the audit remain visible as follow-up work: consent, intersex, sexual/mental health,
substances and positions. Existing guides remain reachable even where a category lacks
an article-role entry.

## Validation and release

Test registry coverage against the live category inventory, unique article ownership,
navigation and locale preservation, section search/category filtering, loading/error/
empty states, utility exclusion and adult gating. Run affected existing tests, typecheck,
lint and production build. Inspect desktop/mobile layouts. Merge through repository CI,
wait for Cloudflare Pages deployment, and verify the nine sections on queer.guide.
