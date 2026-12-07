# Interests & boundaries checklist visibility — simplify

Status: approved 2026-12-08.

## Problem

Settings → Privacy shows the checklist's visibility as ~20 category rows, each with a 4-level select and a
"Share link" checkbox (~40 controls), plus a "Set all" bar, a legend paragraph, a second heading ("Who can see
what" under "Interests & boundaries checklist") and its own Save button — while the rest of the page saves
automatically. The "Share link" checkboxes only matter once a share link exists, and are asked 20 times on a
page that has nothing to do with creating one.

## Design

1. **One main question: "Who can see your checklist"** — Only me · People I unlock · Matches · Members
   (tiers `private` / `unlocked` / `matches` / `members`, unchanged). The shown level is the tier most
   categories have (ties → the most private one; no rows → Only me).
2. **"Different for some categories"** — collapsed, its toggle shows how many categories differ from the main
   level. Open: one row per differing category (category name + select) and "Add a category" to make another
   one differ. A row set back to the main level disappears from the list.
3. **Changing the main level** writes the new tier to every category that currently has the old main level;
   exceptions keep theirs.
4. **Saves automatically**, like the rest of the page. No Save button, no "Set all" bar, no legend paragraph:
   each level's one-line hint sits in its option. One heading.
5. Share-link choices are removed from settings. Share links have had no create/revoke UI since #5463 and
   kink_share_links has 0 rows, so nothing used them. include_in_share stays in the table, unused.
6. The line "Your no's and hard limits are never shown to anyone" stays.

## Not changed

Tables, tiers, `kink_share_view` and every RLS rule. The guided checklist wizard keeps its visibility step,
using the same component with a "Continue" button instead of "Save".
