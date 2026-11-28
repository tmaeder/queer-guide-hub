# Content UX backlog — implementation record (2026-11-28)

Source audit: `.impeccable/critique/2026-11-28T13-27-06Z__queer-guide-admin-content.md`
(reviewed at 6c5634ddf). Branch: `claude/queer-guide-ux-backlog-f99ce6`.

Status key: **changed** · **fine** (already correct, evidence noted) · **n/a** (intentional
product shape) · **not done** (reason).

## Shared root causes (lead)

| Item | Status | Where |
|---|---|---|
| Publication read from sidecar, Draft when absent | changed — per-type record adapter; loading / error / missing / new are distinct | `src/lib/cms/publication.ts`, `WorkflowPanel.tsx`, `CMSEditorLayout.tsx`, `EditorHeader.tsx` |
| Save inserted a `draft` sidecar → DB triggers unpublished live orgs/guides (12,811 active orgs had no sidecar) | changed — sidecar seeded from the row, `ignoreDuplicates`, never written after a failed read | `useCMSEditor.tsx` |
| Visibility/schedule/SEO first write took column default `published` | changed — same seed | `WorkflowPanel.tsx`, `useCMSEditor.updateMetadata` |
| Publish on cms_pages only wrote the sidecar | changed — row `workflow_state` updated | `useCMSWorkflow.tsx` |
| Click vs ⌘Enter publish | changed — both save + validate first; failed save aborts | `CMSEditorLayout.ensureSaved`, `WorkflowPanel` |
| Publish/Unpublish on types with no draft concept | changed — record-model types offer Archive/Restore only | `transitionAllowed` |
| Two SEO editors, sidebar writing dead storage | changed — sidebar is an effective-value preview with jump to the row fields | `SEOPanel.tsx`, `lib/cms/effectiveSeo.ts` |
| Generic tab names, field-count badges, zero-field tabs | changed — `fieldGroupLabels` per type, badges only on validation errors, empty tabs hidden | `types/cms.ts`, `contentTypes/index.ts` |
| Child panels detached from their task | changed — `extraPanels[].group`; every panel states it saves on its own | `CMSEditorLayout.tsx` |
| Guide Picks: all expanded, save-on-blur | changed — compact list, one open, explicit Save pick / Discard, Saving/Saved/Not saved + Retry | `GuidePicksPanel.tsx` |
| Preview hidden in tools; Reset scope unclear | changed | `EditorHeader.tsx` |
| Media / Revisions / Pipeline unclear | changed — "Attached files", "Change history", "Import & automation log" with one-line purpose | `EditorSidebar.tsx` |
| Rich-text toolbar unnamed icons | changed — role=toolbar, aria-label, aria-pressed, roving focus, More formatting disclosure | `EditorToolbar.tsx` |
| Inline public edit save model | changed — contract stated in staff menu (already explicit confirm + toast) | `AdminEditButton.impl.tsx` |
| Staff controls on public pages | fine — already one `AdminEditButton` group | — |
| Review cockpit | fixed regression — transitions from the review request | `CMSEditorLayout.tsx` |

## Coverage by area

See commit messages on the branch for full detail; each row names the variant.

| # | Area / variant | Public | Admin |
|---|---|---|---|
| 1 | Events: upcoming, past, recurring, festival series/edition, programme | changed: shared `calendarDaysUntil` (event + festival agree), honest Entry, Website dropped when = tickets, occurrences show year + dedupe, programme times in event zone, series summarises edition | changed: task tabs, "Event status", programme panel in schedule tab |
| 1b | Trip action (events, hotels) | changed: date/country mismatch explained, opens trip chooser | — |
| 2 | Organisations: venue/operator, support, publisher, hotel, maker, merchant, partner | changed: circular venue↔org link only when org adds info; product families on maker/merchant; seller contact above shop grid; hotel booking summary | changed: one role selector (aria-pressed toggles), task tabs, Hotels dialog grouped + sticky footer, "Save" verb |
| 3 | Geography: country, city, district, place, landmark | changed: country cities preview not repeated; district onward navigation in one block | changed: task tabs; raw CMS/parent diagnostics behind disclosure |
| 4 | Personalities | changed: one job per summary, no duplicate About/birth-year chip, quieter facts | changed: plain-language Profession vs Activities, no storage jargon, task tabs |
| 5 | Milestones | changed: filler classifications hidden, earlier/later first, travel as "Visit this history" | changed: task tabs, date-precision help |
| 6 | Groups: visitor/member/organiser, private/public | changed: low-content About tab removed, members lead with activity | changed: task tabs |
| 7 | News, story collections, episodes | changed: headline-first, one ending continuation, player before leaving, "Back to show", episodes counted as episodes | changed: "Source published on", per-medium help, Publisher |
| 8 | News sources & podcast shows | changed: one latest-episode play unit, Follow group | changed: Feed/Publisher/Distribution/Automation, human frequency units, ingestion vs auto-publish |
| 9 | News authors | changed: "Articles by <name>" + Show all news | changed: named state axis ("Quality check: Passed"), Publisher term; merge counts kept |
| 10 | Guides, lists, quests | changed: index near top on long guides, quests lead with challenge, one freshness date | changed: editorial tabs/help, Picks & Sections as composition tabs, picks panel (lead) |
| 11 | CMS pages: /p/:slug, fixed routes | changed: /p/<slug> redirects to its fixed route, one "Updated" label | changed: one SEO source, Page Type clarified |
| 12 | Marketplace | changed: seller + link warning + disclosure beside phone CTA, one description, variant vs browse links, recommendations after rail | changed: Product/Classification/Imported data, Brand (maker) vs Seller, book/service fields conditional |
| 12b | Size chart table | not done — stored size charts are flattened prose (0 of 4,264 keep structure) | — |
| 13 | Affiliate | changed: disclosure on hotel booking; no public single (n/a by design) | changed: URL-backed named filters, zero vs unavailable, scope note, repair links, bounded partner dialog with Advanced routing |
| 14 | Tags: glossary, legal/clinical | changed: one topic path, one Explore region, labelled external news handoffs | changed: where Description/Short/Long appear, references tab |

## Follow-ups landed

- `/p/<slug>` 301s at the edge for crawlers (#5888); Radix ScrollArea/Select styles carry the CSP nonce (#5890).
- Editor tabs carry `data-field-group`; e2e selects tabs by group, not label (#5890).
- Prose em dashes removed from backlog copy; picks list keeps names readable in narrow columns;
  events, venues and competitions got task-named tabs (this follow-up).
- Verified on prod after deploy: 13 public samples at 1280/390 px, 12 admin editors read-only
  (publication state, tabs, toolbar, picks) with `updated_at` unchanged before/after.

## Known limitations

- Admin surfaces were rendered on prod read-only; no production record was saved or published.
- Size-chart tables need structured source data that does not exist.
- The 13 new strings were translated into all 10 locales by the implementer; native review pending.
- Publishing and trip-mismatch flows are unit-tested; they were not exercised on prod because that
  needs real writes or a user's trip.
