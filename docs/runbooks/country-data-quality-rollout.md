# Countries data-quality rollout

Production rollout: 2026-09-24

## Outcome

The governed Countries contract is deployed to Supabase and the country-facing UI is deployed to Cloudflare Pages. Publication, provenance, geography, rights, linkage, image-health, localization, scoring, and sitemap controls now share database-owned predicates and review queues.

## Baseline and deterministic repairs

| Check | Before | After |
|---|---:|---:|
| Countries | 250 | 250 |
| Review-state prose exposed on live rows | 108 | 0 |
| Missing/undispositioned region | 27 | 0 |
| Invalid indexed territories | 9 | 0 |
| Event/venue country contradictions | 1 | 0 |
| Personality/birth-city country contradictions | 133 | 0 |
| Critical quality-gate violations | — | 0 across all 8 gates |

The two REST Countries `Eastern Asia` aliases were reconciled to the internal `East Asia` region. Review-state prose was preserved in `editorial_drafts` before it was removed from public country rows; citation-free legacy copies were retained as rejected revisions and replaced by 108 citation-backed review drafts.

## Production health snapshot

- 250 countries; 241 indexable.
- 250 currently publication-ready under the safety/publication profile; all 241 indexable countries pass the publication predicate.
- Critical gates: identity 0, hierarchy mismatch 0, editorial leakage 0, rights unaccounted 0, invalid indexability 0, cross-entity contradiction 0, repeated image failure 0, missing importer provenance 0.
- Deterministic remediation: 250/250 covers are locally hosted with source/licence metadata; unexamined `other` categories 0; unresolved geography 0; region review 0.
- Policy-controlled review queues: 108 citation-backed editorial drafts, 1,330 description translations (133 English sources × 10 shipped target locales), and 91 image suggestions. None of these subjective changes were auto-published.
- Advisory freshness: the corroboration workflow completed successfully on 2026-09-24, but the newest available US State Department source year resolved by the importer is 2023, so all 250 rows retain the source-age warning.
- The rollout image-health sweep checked the full active cover set with zero two-strike failures, zero non-local indexable covers, zero missing image provenance, and zero duplicate active cover hashes. The scheduled worker keeps the result fresh.

## Release verification

- Supabase migrations applied and registered in migration history.
- Updated editorial, translation, image-fetch, and image-health Edge Functions deployed and their deployed source contracts verified.
- Cloudflare Pages production release built from the previous production commit plus only the Countries changes.
- Production E2E: 5/5 passed for published copy, review-copy suppression, territory `noindex`, sitemap exclusion/inclusion, and RPC access control.
- Production route/asset smoke: 38 passed, 0 failed.
- Build/type verification: production build and bundle-shape check passed; function typecheck passed; repository typecheck introduced no new errors (12 baseline errors removed).

The advisory queues are intentionally not auto-approved: editorial meaning, translation quality, image relevance/licensing, and ambiguous geography/category decisions require a reviewer by policy.

## 2026-09-25 review-readiness follow-up

The original 108 generated editorial drafts were found to have only generic
landing-page citations and no grounding hash. They were deterministically
retired into rejected audit history, the generator was tightened to prohibit
unsupported cultural claims, and a replacement cohort was generated. All 108
replacement drafts now have claim-level rights and country-fact provenance, a
64-character grounding hash, valid hook length, three to five sentences, and
no banned marketing or second-person language.

Publication is now protected by a database trigger as well as the approval
RPC. The trigger rejects country drafts without claim-level evidence or those
that violate the editorial style contract. The shared publishability predicate
also now converts nullable inputs to an explicit `false`, ensuring territories
without a reviewed SEO override always fail closed.

Run the read-only reviewer preflight at any time:

```sh
PGSSLMODE=require supabase db query --linked --output json \
  -f scripts/data-quality/country-review-readiness.sql
```

The existing authenticated health RPC and Countries Quality Hub now expose a
fail-closed review-readiness summary for editorial, translation, and image
queues. The production snapshot is 108/108 editorial drafts ready, 1,330/1,330
translation suggestions ready, and 91/91 image suggestions ready, with zero
structural blockers in every queue. “Ready” means safe for a human decision;
it does not bypass the approval policy.

The follow-up production verification passed the transactional SQL contract
test, security advisor at error severity, the production build and bundle
shape check, 10 focused unit tests, 5 production browser E2E tests, and the
39-check production smoke suite. During verification, an existing Cloudflare
edge-cache poison was observed on unchanged immutable JavaScript chunks.
Release-unique chunk keys were added and the replacement deployment passed
content-type checks for all 592 built assets from the production domain.
