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
