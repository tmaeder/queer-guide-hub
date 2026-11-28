# Interaction chart and STI guide: table UX

Date: 2026-11-28. Pages: `/tags/interactions`, `/tags/sti-guide` (sections of `/tags`).

## Problem

Measured on queer.guide:

- The interaction grid is 54 × 54 and 3,176 px wide. The column names scroll away with the top of the table, nothing highlights the row and column being read, and rows are alphabetical, so drugs of one class sit apart and brands (Viagra, Cialis, Levitra) are separate near-empty rows.
- Several rows carry 1–3 ratings across 53 columns. Every pair appears twice.
- The reason a pair is risky is only in a native tooltip or in the checker. On a phone the grid is unusable.
- The STI chart is read infection-first, while the likelier question is practice-first ("what am I exposed to through rimming?"). A risky cell does not lead to protection or testing. Empty cells are a faint dot that reads as "safe".

## Who it serves

All three tasks, quick lookups first because they are the phone case:

1. One pair: "MDMA + GHB?", "syphilis from rimming?"
2. One thing against everything: "I'm on SSRIs, what must I avoid?", "what can I catch from fisting?"
3. Browsing the whole picture (educators, harm-reduction workers).

## Design

### Interaction lookup (top of `/tags/interactions`)

- One combobox, up to two substances. Matches names and approved glossary aliases (G/GBL → GHB, Tina → Methamphetamine, Molly → MDMA).
- **One substance:** every rated partner grouped by status, worst first (dangerous, unsafe, caution, low risk). Each row: partner, status pill, the source's note, source name. "Low risk" groups start collapsed. "Not rated" partners are always listed at the end, names only, under the line "No source rates these pairs. Not the same as safe."
- **Two substances:** one answer card: status, both names, note, source link; below it "Everything else with A" and "Everything else with B".
- Picks are in the URL (`?with=ssris,mdma`) and restored on load. Unknown values are dropped.
- A brand resolves to its generic and says so ("Viagra is sildenafil").
- Replaces today's two-select checker.

### Interaction chart (below the lookup)

- Rows and columns grouped by class, same order on both axes, a dark band per group: depressants, stimulants, empathogens, psychedelics, dissociatives, medications.
- Members fold into their class row (Alprazolam, Diazepam, Lorazepam, Midazolam → Benzodiazepines; Heroin, Morphine, Oxycodone, Fentanyl → Opioids). Brands fold into generics. A group can be expanded to show members.
- A toggle, on by default, hides substances with fewer than 5 ratings.
- Sticky first column and header row. Hover or focus highlights the row and column; the selected cell is outlined.
- Click a cell: side panel (bottom sheet on phones) with status, note, source link, the members the rating also covers, and "Check in the lookup".
- Each status keeps its glyph as well as its tint.

### STI guide

- A switch above the chart: **What I do** / **An infection**.
- **What I do:** practice chips, multi-select. Result: every infection with a documented route for any picked practice, worst risk first, each with its protection methods (from `sti_protection_matrix`, which is per infection, not per practice) and source. Infections with no documented route are listed with "No documented route. Not the same as zero risk." A link opens the testing windows.
- **An infection:** today's view.
- Empty cells become a dashed outline; the legend gains "No documented route — not proof of zero risk".
- Click a cell: panel with risk, blood note, source, the infection's protection methods and testing window.
- Practice column headers get a plain-language description on hover and tap (e.g. "Rimming — mouth on anus").
- Phone keeps the per-infection cards and gains the same switch.
- No per-practice protection advice is written: the data does not hold it, and the design does not invent it.

## Architecture

No database or RPC changes. Data comes from the calls the pages already make (`substance_interaction_matrix`, `sti_transmission_matrix`, `sti_protection_matrix`) plus one read of approved aliases for the axis tags.

New units, one purpose each:

| Unit | Kind | Does |
|---|---|---|
| `src/lib/interactions/substanceClasses.ts` | data | Substance slug → class; brand slug → generic slug; display order of classes |
| `src/lib/interactions/lookupModel.ts` | pure functions | One substance → grouped ratings + unrated list; two → one answer; resolve brands; build folded chart rows |
| `src/components/interactions/InteractionLookup.tsx` | component | Combobox, URL sync, result list, answer card |
| `src/components/interactions/InteractionChart.tsx` | component | Grouped grid, sticky headers, crosshair, cell panel |
| `src/components/interactions/InteractionCellPanel.tsx` | component | Side panel / bottom sheet for one pair |
| `src/lib/stiGuide/practiceLookup.ts` | pure functions | Picked practices → merged infection list with protection and unrated list |
| `src/components/sti/PracticeLookup.tsx` | component | Switch, chips, results |
| `src/components/sti/StiCellPanel.tsx` | component | Panel for one cell |

`SubstanceInteractionsPage.tsx` and `StiGuidePage.tsx` become composition. The STI page (~1,000 lines) is split along these units.

Constraints kept: motion-free (health content), glyph plus tint for every status, every source credited, ring-gated marks, design tokens only.

## Errors and empty states

- RPC failure keeps today's behaviour: the STI page says the reference could not be loaded; neither page renders an empty chart as authoritative.
- A substance with no ratings shows "No source rates combinations with X yet."
- A URL pick that matches no substance is dropped silently; two identical picks collapse to one.

## Testing

- Unit: `substanceClasses` covers every axis substance (test fails on an unclassified one); `lookupModel` never drops unrated pairs, sorts worst first, resolves brands, folds members; `practiceLookup` merges practices with worst risk winning.
- Component: lookup URL round-trip, answer card, cell panel content, STI switch and chips.
- E2E against prod (update `tags-substance-interactions.spec.ts`, `tags-sti-guide.spec.ts`): SSRIs + MDMA → "Dangerous" with note and source; on a 390 px viewport, "What I do" → Rimming lists Hepatitis A; the chart's class bands render; no horizontal page scroll on phones.

## Rollout

Two PRs, each merged when green: interactions (lookup + chart), then STI guide. Verified on prod with the e2e above after each.

## Out of scope

Per-practice protection advice; new interaction or STI data; changing the per-tag interaction band on `/tags/:slug`.
