# Interaction chart and STI guide table UX — Implementation Plan

> **For agentic workers:** executed inline in the session that wrote it; tasks are checked off as built. Spec: `docs/superpowers/specs/2026-11-28-knowledge-tables-ux-design.md`.

**Goal:** Make `/tags/interactions` and `/tags/sti-guide` answer one-pair, one-vs-all and browse questions, on phones first.

**Architecture:** Pure functions over the data each page already loads (no RPC or schema change), small components composed by the existing pages. Two PRs: interactions, then STI guide. Standalone warnings and FRANK pair fills were added mid-build at the user's request.

**Tech stack:** React 19, TanStack Query, react-router search params, shadcn Command/Popover/Sheet, Vitest + RTL, Playwright against prod data.

## File map

| File | Responsibility |
|---|---|
| `src/lib/interactions/substanceClasses.ts` | slug → class, class order/labels, brand → generic, members folding into a row |
| `src/lib/interactions/lookupModel.ts` | `indexRatings`, `ratingsFor`, `answerFor`, `resolvePick`, `buildChartGroups` |
| `src/lib/interactions/standaloneWarnings.ts` | sourced "dangerous on its own" texts (FRANK, CDC, PsychonautWiki) |
| `src/hooks/useSubstanceAliases.ts` | approved glossary aliases for lookup search |
| `src/components/interactions/InteractionLookup.tsx` | combobox (≤2 picks), grouped results, answer card |
| `src/components/interactions/InteractionChart.tsx` | grouped grid, sticky headers, crosshair, fold/expand |
| `src/components/interactions/InteractionCellPanel.tsx` | side panel / bottom sheet for one pair |
| `src/components/interactions/StandaloneWarningNote.tsx` | warning note |
| `src/lib/stiGuide/practiceLookup.ts` | `exposuresFor`, practice descriptions, group labels |
| `src/components/sti/PracticeLookup.tsx` | "What I do" chips and result cards |
| `src/components/sti/StiCellPanel.tsx` | STI cell panel |

## Tasks

### Part 1 — interactions (#5898)
- [x] 1. `substanceClasses` + test (every live axis slug classified; folds stay within class).
- [x] 2. `lookupModel` + test (worst first, unrated never dropped, brand → generic, fold/expand, sparse filter).
- [x] 3. `useSubstanceAliases` hook.
- [x] 4. `InteractionLookup` with `?with=` URL state; keep `data-testid="pair-verdict"` and "A + B: Label" text for the existing e2e.
- [x] 5. `InteractionChart` + `InteractionCellPanel`; page composition; hide-sparse toggle.
- [x] 6. Standalone warnings + note in lookup, chart row headers and panel; tests.
- [x] 7. Page tests (URL picks, one-substance list, GHB warning, cell panel) and e2e (shared link, discrimination, GHB warning, class bands, panel).
- [x] 8. Polish: even cell sizes, vertical column names, compact legend beside the chart, chip heights.

### Part 2 — STI guide (#5899)
- [x] 9. `practiceLookup` + test (worst risk wins, blood if any, `none` always listed, descriptions cover all 13 practices).
- [x] 10. `PracticeLookup` (grouped chips with icons, result cards with protection icons) + component test.
- [x] 11. `StiCellPanel`; page: switch (default "An infection"), dashed no-route cells + legend entry, cell click → panel, header descriptions.
- [x] 12. e2e: phone "What I do" → Rimming lists Hepatitis A; Kissing shows the no-route list; no sideways scroll; legend entry.

### Part 3 — FRANK (#5900, warnings in #5898)
- [x] 13. Sweep all 54 substances against talktofrank.com; verify quotes against saved pages.
- [x] 14. Migration `99991795885581`: 8 prose-sourced pairs, NOT EXISTS guard, end-state verify; dry-run on prod.

## Verification
Each PR: unit/component tests, `npm run typecheck` (no new errors), e2e against a local build on prod data, prod e2e after merge.
