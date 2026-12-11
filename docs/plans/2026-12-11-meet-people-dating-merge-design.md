# Meet: one People page with an Everyone / Dating switch (design, 2026-12-11)

Requested by the user on 2026-12-11: `/meet/members` and `/meet/dating` feel
redundant; merge and simplify without losing functionality.

## What was measured

- Production has 25 profiles. All 25 have an intimate profile with
  `opted_in_at`, so the two pages list the same people today.
- Only 2 of the 25 have `dating_matching_settings.dating_enabled`, which is
  what the strict mutual dating predicate reads. For most viewers the Dating
  list is close to empty. 2 likes, 0 matches.
- Both pages already use `MeetPageLayout`, the same city context
  (`readPeopleContext` + `useIntentLocation`), the same "Live map" action and
  a people grid. They differ in nav tab, header, filter shape and card.

## What must stay separate

Dating discovery is filtered on the server in both directions
(`dating_private.pair_ok`) before ranking, and
`docs/plans/2026-11-24-strict-mutual-dating-design.md` forbids falling back to
generic discovery. It is 18+, signed-in only and `noindex`. The member
directory is public and indexable. So the PAGE merges and the DATA does not:
no shared query, no shared route, no shared empty or error state.

## Target

| | Everyone | Dating |
|---|---|---|
| URL | `/meet/members` (indexable, unchanged) | `/meet/dating` (noindex, unchanged) |
| Who sees the switch option | everyone | signed-in members only |
| Query | `useUserDirectoryQuery` | `useIntimateDiscovery` (strict mutual) |
| Card links to | `/user/:id` | `/user/:id/dating` |
| Actions | Live map, Connections | Live map, Go live (dating audience), Grid/Deck, Edit dating profile, matches |
| Filters | search, location, age, gender, interests, more (occupation, education, verified, business) | role, age, body, into, hanky |

- **Navigation.** The Meet bar becomes Meetups · People · Groups. Dating
  leaves the primary row and stays a registered Meet destination, so the
  People tab is lit on `/meet/dating` and on the onboarding page. Registry:
  `parent` on `MEET_MODULES` (travel → people, nearby → members, dating →
  members) replaces the hard-coded id list in `MeetNav`.
- **Switch.** One link pair under the page title, `Everyone | Dating`, with
  `aria-current`. It is navigation between two URLs, not tabs. Explicit
  city/trip/event context travels with it (`peopleContextHref`). Signed-out
  visitors never see it; signed-out `/meet/dating` keeps `MeetSignInPrompt`.
- **Header.** One compact header for both views: title "People", subtitle
  per view, actions per view. The editorial photo opening on Everyone is
  dropped so the header does not jump when switching. The dating safety line
  stays Dating-only.
- **Toolbar.** Members adopts the menu-button filter row Dating already has.
  The menu primitives (`FilterMenu`, trigger, multi-select, chip row) move to
  `src/components/people/FilterMenu.tsx` and both filter components use them.
  Signed-out visitors keep search only, as today.
- **Card.** One `PersonTile` shell (avatar, name, meta line, overlay link,
  corner action slot, badge slot). Everyone fills it with interests chips,
  message button and the "Dating" mark; Dating fills it with the like heart,
  match badge, hanky match and "active now". Deck stays Dating-only.
- **Filters across a switch.** Not carried. The two vocabularies differ
  (members `ageRange` vs dating age bands) and a dating filter must never
  appear in Everyone. City context is the only state that crosses, and it
  already travels in the URL.

## Phases (one PR, four commits)

1. Navigation and switch: registry `parent`, `MeetNav`, `PeopleViewSwitch`,
   shared header via `MeetPageLayout`'s `switcher` slot; `Community` and
   `Cruising` render through it.
2. Shared toolbar: extract the menu primitives; rewrite
   `UserDirectoryFilters` as a menu row with an active-chip row.
3. Shared card: `PersonTile`; `UserDirectoryGrid` and `DatingTile` use it.
4. Copy and meta, then verification.

## Not done, on purpose

- Nearby stays a map action. It publishes live location and has its own
  consent step; a third view would blur browsing and broadcasting.
- No database change, no new query, no redirect.

## Verification

- `npm test` (MeetNav, Cruising, UserDirectory*, IntimateDiscovery*,
  hubModules, meetRedirects), `npm run typecheck`, `npm run lint`, build.
- Signed-out: no switch, no Dating tab, `/meet/dating` shows the sign-in
  prompt with h1 "Dating".
- Signed-in: one lit People tab on both URLs, switch keeps `?city=`.
- e2e specs that assert the dating h1 are updated to the new "People" h1.

## Built (2026-12-11)

- Step 1: `MEET_MODULES[].parent`, `MEET_PRIMARY_MODULES`, `PeopleViewSwitch`,
  `MeetPageLayout` `switcher` slot. Signed-in `/meet/dating` h1 is now
  "People"; signed-out `/meet/dating` keeps the "Dating" sign-in prompt.
- Step 2: `components/people/FilterMenu.tsx` (row, popover trigger,
  pressable options with a `single` mode, active chips). Members filters
  are Location · Age · Gender · Interests · More; the chip row now lists all
  eight filter kinds (it previously showed three). Sort stays on the
  results bar.
- Step 3: `components/people/PersonTile.tsx` with `photo` (Dating) and
  `row` (Everyone) layouts. The row layout keeps the round avatar because
  `AvatarDecor` draws the member's flag ring and hanky pocket around a
  circle; a square photo would drop it.
- Step 4: translations for the switch and filter region in all 11 locales,
  page tests for both views, e2e `cruising-guide.spec.ts` updated to the
  People heading.

Measured while building: 0 of 25 profiles have a bio or website, so the
row card's bio and Website line render for nobody today. They stay, since
the editor writes both.

## Revision: one list, Dating as a filter (2026-12-11, same day)

The user asked for one view of all members with dating as a feature within
it, instead of two views behind a switch. Built that way; the Everyone |
Dating switch (`PeopleViewSwitch`, `MeetPageLayout`'s `switcher` slot) is
removed.

- **Dating is a toggle**, first in the filter row and set off by a rule
  (`DatingToggle`, `aria-pressed`). Signed-in members only. It still moves
  between the two URLs (`/meet/members` off, `/meet/dating` on) because the
  lists are two queries with different rules: dating stays strict mutual,
  18+ and noindex, and never falls back to the directory. Explicit
  city/trip context travels with it; filters do not (different
  vocabularies). Old links, the live map's dating-area links and the
  signed-out `/meet/dating` sign-in prompt are unchanged.
- **Same header in both states**: title People, the same actions (Live
  map, Connections; `PeopleHeaderActions`), which take their own row on a
  phone. Dating adds only its one-line safety note.
- **One card**: both lists use the square-photo `PersonTile` on the same
  3/4/6-column grid, so toggling keeps the page's shape. Members' flags and
  worn hanky move from the avatar ring onto the photo (`PhotoDecor`, same
  `useAvatarDecor` source and spoken label); verified is a mark on the
  photo; the message button sits in the corner where Dating has the heart.
- **What moved off the member card**: bio, occupation, education, gender,
  website, "Joined" and what they are here for. All are on the profile one
  tap away, and the filters still use them. Measured: 0 of 25 profiles have
  a bio or website today.
- **Not opted in**: Dating on shows the toggle (so you can switch back) and
  a short prompt to set matching preferences.
