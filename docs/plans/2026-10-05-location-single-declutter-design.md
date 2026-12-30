# Location singles — task-first declutter

Approved 2026-10-05. Village, city, and country pages remain a loose family rather than one rigid template, but share a task-first opening, one action hierarchy, horizontal section navigation, progressive disclosure, and a grouped discovery ending.

## Decisions

- Put safety, essential facts, and the real map in the opening overview; never append them after the mobile body in a reflowed desktop rail.
- Keep country rights, city places/districts/events, and village parent-city/walk/events visible. Collapse secondary editorial, travel, statistics, news, photography, and discovery content without deleting it.
- Deep links open collapsed sections and focus their heading. Existing singles remain expanded unless they opt into the additive disclosure contract.
- Keep one primary trip action. Keep one canonical Save control and move website, social, report, and edit affordances into an overflow menu.
- Group recommendation rails under lazy-mounted “Explore more” disclosures, with provenance at the page ending.

## Acceptance

- Safety and map context appear within the first two 390px mobile screens.
- Representative rich pages lose at least 35% of their default height without removing safety-critical content.
- Empty-section filtering, station/section parity, gated content, routes, metadata, and localization behavior remain compatible.
- Keyboard disclosure controls expose `aria-expanded`; selecting or loading a section hash reveals the requested content.

## Measured implementation result

- Germany: 9,335px → 5,132px desktop (45.0% shorter); 11,886px → 7,542px mobile (36.5% shorter).
- Berlin: 5,243px desktop and 6,495px mobile with the safety summary, facts, and map in the opening overview.
- Chueca: 4,162px desktop and 5,738px mobile. The first eight of 24 walking stops remain visible and the rest open inline; there is no late mobile rail.

## Verification

- The 1440px/390px browser matrix passes for Germany, Berlin, and Chueca, including first-two-screen map/safety placement, one primary trip action, canonical Save controls, live section anchors, overflow focus return, and horizontal-overflow checks.
- Hash-targeted disclosures open and focus their headings on all three page types.
- Kabul opens its city rights detail by default, Edinburgh keeps it collapsed, and Afghanistan retains the explicit death-penalty warning and full rights record.
- Automated accessibility checks report no serious or critical axe violations and no heading-level jumps on the representative pages.
- Focused unit coverage passes for the shared location overview, action popover, deferred exploration groups, section filtering/disclosures, reduced-motion navigation, authenticated city rendering, and the three location pages.
