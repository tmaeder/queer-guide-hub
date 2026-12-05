# Knowledge places

Approved on 2026-12-04: add Places to the Knowledge hub using existing Queer Guide country, city and queer village records.

Use `/knowledge/places`, shared Knowledge navigation, searchable country → city → village hierarchy, counts and localized links to existing detail pages. Keep countries without cities visible and preserve villages whose parent is absent through explicit unassigned groups. Search is URL-backed and preserves parent context. Fetch compact public columns with stable pagination, respect existing access policies, exclude duplicates, and show loading, retry and empty states. No worldwide import or schema changes.

Extend existing monochrome editorial system and section registry, including translations, crawler metadata and navigation ownership. Verify hierarchy, search, pagination, navigation, localized links, build and live desktop/mobile behavior before considering work complete.

## Approved Atlas revision

Approved on 2026-12-04: replace the long country disclosure list with an Atlas explorer. A compact heading and global search lead into continent filters. Desktop uses a searchable country index beside a selected-country pane with guide link, counts, alphabetic city grid, quieter region labels and village links beneath each city. Mobile uses a country selector above the same reading flow. Country and continent selections are URL-backed. Preserve all existing public records, missing-parent groups, pagination, loading/retry/empty states, locale prefixes and access policies. Keep the incumbent editorial typography and restrained tonal grouping; use existing country imagery only through the established image policy.

## Approved magazine bento replacement

User rejected Atlas presentation, chose magazine front page, requested matching existing bento pages, then approved composition A and instructed build and deploy. Approved comp: `.impeccable/mocks/places-magazine/a.png` (prompt and approval in matching JSON sidecar).

Keep existing Anton/DM Sans, track colors, panel radii, 16px grid gaps and Knowledge navigation. Opening uses seven-column pink Germany lead spanning two rows, with five-column ink Mexico and blue Switzerland features beside it. Each has a dedicated photograph above its title, a country link and visible source credit. Yellow city-link band follows, then continent navigation and complete searchable directory. Use real credited country imagery from existing public records; conceptual skyline imagery and incorrect navigation labels in comp are not production assets or authoritative copy. No invented safety claims, destination ratings or new content imports.

Directory initially shows all countries without preselecting a detail pane. Country selection, continent selection or global search reveals existing country/city/village hierarchy. Preserve URL state, full pagination, orphan groups, empty/retry states, localized routes and village expansion. Phones stack features in reading order and use existing country selector for scoped results. Search skips editorial opening; browse-all anchor and country/continent actions focus directory. Build/test, scoped detector, independent finish review, live deploy and Chrome verification required.

## Approved photographic continent index

User requested redesigning lower Country index, chose a mix of continent chapters and photographic country tiles, then approved `.impeccable/mocks/country-index/hybrid.png`: “Approved. Build it and deploy.” Existing magazine remains unchanged. Europe and North America lead the chapter sequence, then remaining continents. Each chapter shows four representative existing country tiles and a counted Show all action; expansion exposes its complete alphabetical catalogue. Existing country filtering searches all records immediately, including initially undisplayed countries. Phones show two tiles per row; desktop shows four. Country selection retains existing city/village details, compact sidebar and mobile selector. Continent filters now scope photographic chapter browsing instead of automatically selecting a country. Global city/village search retains parent context.

Use existing credited public country photography and real derived counts. Missing or failed images leave complete text tiles; credits remain independent from country actions. No image imports, new database schema, ratings or safety claims. Approved mock scenery is representative only. User additionally requested faster loading: measure Chrome cold loads, decouple first magazine render from full city catalogue, bound parallel page reads, lazy-load gallery media, and preserve complete/error-safe data results. Verify functional, performance, accessibility, responsive and deployed behavior.

## Approved city and village editorial bento

User approved `.impeccable/mocks/city-village/a.png` and requested fast loading. Extend selected-country details, preserving country summary/sidebar and directory behavior. Village grid has one pink photographic lead, ink/cyan compact companions and quiet white cards, including parent city names and complete expansion. Cities stay alphabetical in three desktop columns, two phone columns, with photographs for only the first three cards and compact white subsequent cards. Existing nested village links, region labels and 36-city pagination remain.

Core directory payload stays unchanged. Public record photo metadata loads separately for only lead village/first three city IDs, on approach to viewport, cached for 15 minutes. Images use existing shared pipeline, responsive sources, actual credits, reserved geometry and failure collapse. Generated comp imagery/credit names are illustrative only. Tests cover retained hierarchy/pagination and bounded photo requests; Chrome checks cover desktop, phone, keyboard, errors, accessibility and cold loads. Deploy through normal PR checks and Pages workflow; verify live.

## Requested photo coverage extension

User requested photos on missing city/village cards while retaining fast loading. Every displayed card becomes eligible for its own actual record photo. Metadata is shared in bounded groups of 12 displayed records, fetched only near viewport; cached15minutes. Main directory payload stays unchanged, offscreen thumbnails stay deferred, and responsive widths fit actual cards. Preserve verified source credits, quarantine and graceful genuine failure.

Source missing photos from geographically matched, licensed Wikimedia material with recorded author, license, file page and location evidence. User confirmed the entire worldwide catalogue. Source all missing city records in verified batches, including held records only where a grounded curated replacement is available. Complete the eight missing public village photos and expose existing photos on every displayed card. Record unmatched or unlocated records explicitly; never substitute unrelated scenery. No source substitution for malformed/unlocated records.
