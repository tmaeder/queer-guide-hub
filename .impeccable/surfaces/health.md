---
name: queer.guide Health
description: Existing health guides, chemsex charts, topic routes and support services within Knowledge.
---

# Surface brief: Health

Read surface at `/tags/health`. Extend the established Knowledge paper/ink world; authority remains `PRODUCT.md`, root `DESIGN.md` and `docs/design-system/README.md`. Approved scope lives in `docs/plans/2026-12-02-health-section-design.md`. This records the local composition, not a new identity or token system.

## Reading sequence

The shared Knowledge header introduces Health and keeps the six peer destinations visible. Sexual health and testing lead with the STI guide, testing finder and protection methods. Chemsex and harm reduction follows with direct links to the Chemsex Wheel, pharmacosex model, drug interaction chart, consent diagram and myths/facts. Five glossary topic routes, support organizations and crisis support follow. Source links close the page.

The index describes destinations without reproducing clinical guidance or presenting database counts as evidence of completeness. Existing guides and charts remain at their original URLs. Chemsex links retain their exact section fragments; database utility classification does not establish whether a resource renders publicly.

## Existing components and layout

Use `KnowledgeHeader`, `PageContainer`, `LocalizedLink` and `TransitIcon`. Preserve existing condensed display headings, body typography, semantic foreground/muted colors, hairline borders and shared radii. Health selection inverts ink and paper and exposes `aria-current="page"`; do not introduce a separate health accent palette.

Resource sections stack on phones. At the large breakpoint, their heading and description occupy one column while links occupy a column twice as wide. Reading copy retains the existing reading measure. Section spacing increases from the existing 48px step to 64px at the medium breakpoint. Knowledge navigation uses two columns, three at large and six at extra-large.

Each resource row has a visible bold label, optional muted description and decorative directional arrow. Rows retain at least 44px interaction height, 16px padding, a muted hover wash and a foreground focus outline. Long labels wrap; arrows remain separate. Source links use ordinary underlined text and the same interaction-height/focus conventions.

## Navigation and states

Internal destinations retain the reader's locale and ordinary browser history. All eleven interface locales contain the Health labels and copy. STI and drug-interaction pages mark Health as their Knowledge section, including loading/error branches. The resource index itself is static navigation and introduces no data-loading dependency or new authentication state.

Preserve each destination's existing safety and age gates. The tag page's section spy waits while an age gate replaces its headings, so an incoming chart fragment survives until the content can render. Do not change gates to make a chart link appear to work.

## Implementation evidence

Primary sources: `src/pages/HealthPage.tsx`, `src/components/knowledge/KnowledgeHeader.tsx`, `src/config/navigation.ts`, `src/pages/StiGuidePage.tsx`, `src/pages/SubstanceInteractionsPage.tsx` and `src/pages/TagDetail.tsx`. Crawler introduction and metadata live in `functions/_lib/routeBody.ts`, `functions/_lib/routeMeta.ts` and `functions/_lib/translatedRoutes.ts`.

Desktop and phone captures reviewed at 1440×1000 and 390×844; the scoped finish review returned `ship` with no material visual fixes. Build, functional checks and live deployment remain the parent implementation workflow's verification record. No new visual assets, global tokens or component primitives were introduced.
