# SEO first release

Approved December 1, 2026: combined SEO rollout across travel, news, people and marketplace. This first release repairs confirmed production defects before expanding content.

## Changes

- Resolve news topic labels to published glossary slugs; unresolved labels remain readable without broken links.
- Resolve personality country links to canonical country slugs.
- Restrict city recommendations to published, non-duplicate, non-placeholder destinations.
- Keep public hub metadata consistent between initial HTML and client rendering; use existing metadata definitions.
- Use verified maker descriptions for marketplace search descriptions.

## Verification and release

Add regression coverage for canonical links, publication filters and metadata parity. Run affected unit tests, lint, type checks and production build. Ship through the existing main-branch Cloudflare Pages deployment workflow. Verify the live build ID, rendered links, metadata and existing SEO checks.

## Following releases

Connect Search Console reporting (currently skips missing credentials), establish section-level baselines, prioritize existing query demand, improve substantive content, then expand successful clusters. No traffic forecasts without measured baselines. Keep existing publication, privacy and safety gates.
