---
name: queer.guide Health
description: Existing health guides, chemsex charts, topic routes and support services within Knowledge.
---

# Surface brief: Health

Read surface at `/tags/health`. Extend the established Knowledge paper/ink world; authority remains `PRODUCT.md`, root `DESIGN.md` and `docs/design-system/README.md`. Original scope lives in `docs/plans/2026-12-02-health-section-design.md`; the approved photographic refinement lives in `docs/plans/2026-12-02-health-layout-design.md`. This records the local composition, not a new identity or token system.

## Reading sequence

The shared Knowledge header introduces Health and keeps peer destinations visible. Sexual health and testing lead with a dominant photographic STI guide beside a compact testing feature and protection link. Chemsex and harm reduction follows with four distinct diagram previews linking to the Chemsex Wheel, pharmacosex model, drug interaction chart and consent diagram; myths/facts remains a separate row. Five compact glossary topic routes precede the photographic care/support band. Source links close the page.

The index describes destinations without reproducing clinical guidance or presenting database counts as evidence of completeness. Existing guides and charts remain at their original URLs. Chemsex links retain their exact section fragments; database utility classification does not establish whether a resource renders publicly.

## Existing components and layout

Use `KnowledgeHeader`, `PageContainer`, `LocalizedLink`, `TransitIcon`, `Image` and `ImageCredit`. Preserve existing condensed display headings, body typography, semantic foreground/muted colors, hairline borders and shared radii. Health selection inverts ink and paper and exposes `aria-current="page"`; no separate health accent palette is introduced.

Resource sections stack on phones. At the large breakpoint, the sexual-health area splits into a two-thirds STI feature and one-third testing/protection column. Within the STI feature, image and display-scale title sit side by side from the small breakpoint. Chart cards use one column on phones, two from small and four at extra-large; their neutral preview panels keep a 2:1 aspect ratio. The topic heading occupies one-third of the large layout beside a compact two-column directory. The support band splits image and copy evenly from the medium breakpoint. Reading copy retains the existing reading measure; section spacing increases from 48px to 64px at medium.

Cards use the existing paper surface, container radius and soft shadow. Resource labels remain bold, descriptions muted and directional arrows decorative. Compact rows retain at least 44px interaction height, 16px padding, a muted hover wash and a foreground focus outline. Long labels wrap; arrows remain separate. The support organizations action inverts ink and paper; the crisis-support action stays underlined. Source and photographer links use native anchors with visible focus.

## Photography and chart previews

Photographs retain full color, without overlays or duotone. Each source is a real Pexels photograph with a visible photographer/source credit linking to its original photo page:

| Role | Pexels source | Photographer | Framing |
| --- | --- | --- | --- |
| STI guide | [2306813](https://www.pexels.com/photo/four-women-posing-for-photo-2306813/) | Rosemary Ketchum | Centered; 3:2 on phones, fills the split feature from small. |
| Testing | [4918531](https://www.pexels.com/photo/happy-couple-doing-candid-poses-4918531/) | RDNE Stock project | Wide hero aspect; object position 50% 30% retains faces and rainbow shirts. |
| Care/support | [17647939](https://www.pexels.com/photo/people-wearing-pride-t-shirts-17647939/) | Ph Belu Jurado | 3:2 on phones, fills the support band from medium; object position 50% 48%. |

The existing `Image` primitive handles responsive source selection and CDN delivery. The STI photograph loads eagerly with high fetch priority; testing and support load lazily. Descriptive alternatives live under `health.photos` in all eleven locales. User requested queer people and community rather than forest imagery. The lead photograph shows friends with rainbow flags at Pride; the testing card shows a playful pair in rainbow shirts; the support band shows a Barcelona Pride gathering. Sources explicitly describe LGBTQ+ scenes. Alternatives describe visible scenes without assigning individual identities or health status; photographs do not depict testing. Credit anchors remain external and are not locale-prefixed.

`HealthChartPreview` supplies four decorative, ink-colored SVG thumbnails: a seven-sector wheel, pharmacosex node geometry, a neutral interaction matrix and a consent loop. Their shapes identify navigation destinations; they carry no clinical labels, risk ratings or safety colors. Actual chart content remains at its existing guide URLs.

## Navigation and states

Internal destinations retain the reader's locale and ordinary browser history. All eleven interface locales contain the Health labels and copy. STI and drug-interaction pages mark Health as their Knowledge section, including loading/error branches. The resource index itself is static navigation and introduces no data-loading dependency or new authentication state.

Preserve each destination's existing safety and age gates. The tag page's section spy waits while an age gate replaces its headings, so an incoming chart fragment survives until the content can render. Do not change gates to make a chart link appear to work.

## Implementation evidence

Primary sources: `src/pages/HealthPage.tsx`, `src/components/health/HealthChartPreview.tsx`, `src/components/knowledge/KnowledgeHeader.tsx`, `src/config/navigation.ts`, `src/pages/StiGuidePage.tsx`, `src/pages/SubstanceInteractionsPage.tsx` and `src/pages/TagDetail.tsx`. Crawler introduction and metadata live in `functions/_lib/routeBody.ts`, `functions/_lib/routeMeta.ts` and `functions/_lib/translatedRoutes.ts`.

Desktop and phone captures reviewed at 1440×1000 and 390×844; all three photographs loaded, neither viewport overflowed horizontally, and the scoped finish review returned `ship` with no material visual fixes. The mechanical detector returned no findings. Build, functional checks and live deployment remain the parent implementation workflow's verification record. This refinement adds stock-photography references and a local diagram-preview component without introducing global tokens or changing guide destinations, locales or safety gates.
