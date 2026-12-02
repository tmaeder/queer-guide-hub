# Festivals integration

Approved 2026-12-02: integrated festival directory and matching detail pages.

Preserve Queer Guide's paper/ink surfaces, Anton display typography, transit marks,
photography, semantic radii, shared cards and sticky header offsets. This is a
Read/discovery surface within the existing visual system, implemented directly in code.

- Compact masthead with Events/Festivals navigation and useful discovery links.
- Search and type controls remain URL-backed. Month anchors stay shareable and
  horizontally scroll on phones. Limit initial cards per month; disclose remaining
  festivals within each month without losing filters or navigation.
- Cards use station marks, readable date/place hierarchy, programme affordances,
  and existing save/trip actions against the next event edition.
- Detail pages retain the shared SinglePage shell. Lead with programme access,
  add the existing trip action and useful city/event discovery links.
- Fix the Going out entry point and add festival discovery to Events and browse navigation.
- Preserve existing factual content, localisation, privacy and data access rules.

Validation: targeted component/navigation tests, lint, typecheck, production build,
desktop and mobile browser inspection, required CI, main deployment and live smoke checks.
