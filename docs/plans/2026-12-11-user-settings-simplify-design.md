# User settings — simplify

Status: proposal, 2026-12-11. Builds on `2026-12-07-privacy-settings-simplify-design.md` (kept as is).

## What is there today (measured from the code, 2026-12-11)

`/settings` has **12 sections** (`src/components/profile/settingsNav.ts`) rendering **about 60 cards**
from ~30 components (`src/components/profile/ProfileEditor.tsx`).

| Section | Cards | What it holds |
|---|---|---|
| Profile | ~10 | avatar, photos, vibe, name, pronouns, about, details, social links, link page |
| Identity | 5 | gender & orientation, flags, coming out, relationships, disability |
| Body & about | 4 | build, height/weight, sizes, "show on my profile" |
| Dating & 18+ | ~6 | discovery, matching rules, intimate profile (7 sub-steps) |
| Travel | ~11 | 8-part preferences editor, booking inbox, collapsed "Review search preferences" (vibes & languages, a mirror card) |
| Notifications | 3 | inbox, push, email |
| Language & display | 2 | language, currency, theme, accessibility |
| Privacy & visibility | 7 | who sees what, checklist visibility, cookies, blocked, moderation, Bluesky |
| Sign-in & security | 8 | overview, username, signing in, password, 2FA, sessions, message devices, backup key |
| Verification | 4 | read-only trust level, linked accounts, contribution tier |
| Your data | 1 | export, delete |
| Association | 1 | flag-gated membership |

The 12 sections are not the main problem. The problems are below.

### 1. The same control in two or three places

| Control | Where | Files |
|---|---|---|
| Discreet notifications | Privacy **and** Security **and** a prompt inside the push card | `PrivacyTab.tsx:382`, `SecurityOverview.tsx`, `PushNotificationSettings.tsx` (`DiscreetModePrompt`) |
| Passkey on/off | Security overview **and** the "Signing in" card two cards below | `SecurityOverview.tsx`, `PrivacyTab` with `showSecurity` |
| Two-factor on/off | Security overview **and** the 2FA card | `SecurityOverview.tsx`, `TwoFactorSettings.tsx` |
| Other sign-ins / devices | overview count line **and** the sessions card **and** the devices card | `SecurityOverview.tsx`, `SignedInSessions.tsx`, `MessageDevicesSettings.tsx` |
| Budget, accessibility needs | the travel editor **and** `PreferencesMirrorCard` on the same page, whose links say "Edit in Travel preferences" and point at the page you are on | `TravelPreferencesEditor.tsx`, `PreferencesMirrorCard.tsx` |
| "I am 18 or older" | three separate confirmations: dating discovery, intimate profile, "Show adult content" | `DatingMatchingEditor.tsx:446`, `IntimateTab.tsx` (`consent_18plus_at`), `ModerationSettings.tsx:77` |
| Where you live | "City, country" free text (Profile) **and** "Home city" picker (Travel), which pre-fills from the first | `BasicInfoTab.tsx`, `TravelPreferencesEditor.tsx` |

### 2. Visibility switches live in five sections

Who-sees-what is answered in Privacy (main level + four rows), but also in Body ("Show on my profile"),
Dating (intimate profile show/hide, discovery switch), Profile (public link page) and Privacy again for
the checklist and Bluesky publishing. There is no single place that answers "what can other people see
right now".

### 3. Five save models on one page

| Model | Where |
|---|---|
| Autosave after 3 s, status line | Profile, Identity, Privacy form fields |
| Autosave after 3 s, **no** status line | Security switches (see bug A) |
| Instant on toggle | display, moderation, inbox, push DM switch, blocked, devices |
| Explicit Save button | travel, body, dating (sticky bar), intimate profile (second Save on the same page), status, photo captions |
| Two separate Save buttons in one card | email ("Save activity email settings", "Save email preferences") |

A member cannot tell, card to card, whether a change is kept.

### 4. Bugs found while measuring

- **A. Security saves silently.** Discreet notifications, quick exit and sign-in alerts call
  `onPrivacyChange` → `markDirty`, and the 3-second autosave effect in `ProfileEditor.tsx` is not gated by
  section, so they do save — but the status line is shown only when `autosaves` is true
  (`ProfileEditor.tsx:411`, `610`), which excludes `security`. On a safety control the member gets no
  confirmation.
- **B. Unsaved edits are lost on section switch.** `Settings.tsx` flushes only `editorRef.savePending()`,
  i.e. the Profile/Identity/Privacy form. Dating, intimate profile, body, travel and email hold their own
  drafts with no flush and no `beforeunload`; clicking another section discards them without a word.
- **C. Fields written with no UI.** Every autosave writes `phone`, `website` and `age_range`
  (`ProfileEditor.tsx:334-337`), none of which has a control any more. It rewrites the loaded value, so an
  edit made elsewhere in between is overwritten.
- **D. Travel preferences live in two stores.** One form writes `profiles.travel_preferences` (jsonb) and
  `user_travel_preferences` (table); budget goes to both (`TravelPreferencesEditor.tsx` `save`). Readers
  split between them: `ItineraryGenerator`, `PersonalisedTripPackages`, `PersonalizedTripPlanner` read
  the table; `useAccessibilityMatches`, `usePreferenceChips` read the jsonb; `useHomeRegion` and
  `generateItinerary` read both.
- **E. Copy that is no longer true.** Body's subtitle says "Part of the 18+ intimate profile", but the
  body profile also feeds marketplace size filters (`MarketplaceFilterSheet.tsx`) and is shown on the
  normal profile. The push card is titled "Travel reminders" but also switches message notifications, and
  its docstring says it lives under Travel. The Security subtitle ("Your handle, passkey and password")
  names three of eight cards.

## Principles

1. **One home per control.** Other places link to it or show its state; they do not repeat the switch.
   Safety controls get one home where people look for safety (Security), and a one-line link elsewhere.
2. **Two save models only.** Switches, chips and selects save on change and say so inline. Text fields
   autosave with the existing status line. No Save buttons except where a change is a commitment
   (password, username, delete account, sending a passphrase).
3. **State before controls.** Each section opens with what is true now ("Your profile: Members", "Dating
   discovery: hidden", "Two-factor: off"), then the controls.
4. **Nothing hidden behind a "Review" disclosure** that holds real settings.
5. **Ask for 18+ once.**

## Target structure

Same three groups, 12 sections → 10, ~60 cards → ~32. URLs of removed sections redirect
(`legacySettingsDestination` already handles this).

### You

**Profile** — avatar & photos (one card), vibe, name & handle (username moves here from Security; people
look for their handle next to their name), pronouns, about, details, links (social links + link page in
one card).

**Identity** — unchanged.

**Body & sizes** — renamed, copy corrected (bug E). The "show on my profile" switch stays next to the
data; Privacy shows its state (see Privacy).

**Dating & 18+** — one page, one save model:
1. Status line: "Dating discovery: on/off · Intimate profile: visible/hidden".
2. Who you want to meet (matching rules).
3. Your intimate profile. (Its "Your age" step already shows the band read-only when a date of birth
   is known; an earlier draft of this plan listed it as a duplicate question, which it is not.)
4. One Save bar for the page, not two.

### Preferences

**Travel** — one editor, all chips save on tap: interests, style, budget, stay type, transport,
accessibility needs, safety threshold, home city, **vibes and languages you speak** (out of the
disclosure). `PreferencesMirrorCard` is deleted. Booking inbox stays as its own card.

**Notifications** — one table instead of three cards:

| | Inbox | Push (this device) | Email |
|---|---|---|---|
| Messages | — | on/off | daily unread digest |
| Trips & reservations | — | 30-min reminders | trip invitations |
| Likes, comments, mentions on my posts | on/off each | — | — |
| Groups & community | — | — | mentions in group posts |
| New sign-ins | — | — | on/off (moved from Security) |
| Newsletters & updates | — | — | topics |

Every cell is a setting that exists today (`InboxPostSettings`, `PushNotificationSettings`,
`EmailPreferences`, `PrivacyTab` sign-in alerts); the table only puts them in one grid. Empty cells are
channels that have no setting today — adding any is a separate decision.

Below it: "Push on this device: Turn on" (device permission), quiet hours, and a status line "Discreet
notifications: on — change in Security". Every cell saves on change; the two email Save buttons go.

**Language & display** — unchanged contents. Its "Language" is the site language; "Languages you speak"
(Travel) gets that exact label so the two are not confused.

### Account

**Privacy** — the 2026-12-07 design, plus:
- A **"Also shared"** summary under the main level: body & sizes, link page, intimate profile, dating
  discovery, interests checklist, Bluesky — each with its current state and a link to its control. This
  is the one place that answers "what can people see".
- Two headed parts on one page: **Who sees you** (visibility, open web, Bluesky, cookies) and **What you
  see** (adult content, content labels, muted words and accounts, blocked members).
- The discreet-notifications switch is removed here (lives in Security).

**Security** — 8 cards → 4:
1. **Staying safe**: discreet notifications, quick exit, and a line "Sign-in alerts: on — change in
   Notifications".
2. **Sign-in methods**: passkey, password, two-factor — each a row with its state and one action. The
   separate overview statuses and the "Signing in" card go.
3. **Where you're signed in**: sessions and message-encryption browsers merged into one list (one row per
   browser: signed in, can read messages), with one "Sign out everywhere else".
4. **Message backup key**.

**Account** — replaces Verification, Your data and Association: trust level (read-only, with the link to
tier progress), membership (when the flag is on), download your data, delete account.

## Data-model changes (separate PRs, each with its own migration)

- **One 18+ confirmation.** Use the existing profile date of birth / age check as the single source;
  dating discovery, intimate profile and adult content each keep their own opt-in switch but stop asking
  again. Needs a reading of where `adult_consent_at` and `consent_18plus_at` are enforced server-side
  before anything is removed — this is a gate, not a label.
- **One travel-preferences store.** Pick `user_travel_preferences` (typed columns, already read by trip
  generation) and move interests, style, stay type, accessibility needs and safety threshold into it;
  keep `profiles.travel_preferences` read-only until every reader moves, then drop the writes.
- **Stop writing `phone`, `website`, `age_range` from the settings form** (bug C). No migration; remove
  them from `handleSave` and `ProfileFormData`.

## Phases

Status: P0 shipped in #6457, P1 in #6462, the P2 overviews (Also shared, the Privacy split, the Dating
status line) in #6464, the Notifications table in #6467. Two changes from the table above: sign-in
alerts stay in Security's "Staying safe" (a safety switch, and Notifications does not save
`privacy_settings`), and newsletters keep a button, because subscribing sends a confirmation email and
must be one deliberate action. Last P2 step, this PR: Travel saves shortly after each change (a
home city guessed from the profile address stays a suggestion until confirmed), and Dating has one
Save bar for matching preferences and the intimate profile. Next: P3.
P1 note: The Account section keeps the `/settings/data` slug:
`/settings/account` already redirects to Security for old username/password links, so reusing that
name would send those links to the wrong place.

**P0 — bugs, no visual change** (small, ship first)
- A: show the save status line on Security, or switch its toggles to save-on-change.
- B: a shared "unsaved changes" registry that `Settings.tsx` flushes or confirms before switching
  sections; `beforeunload` for the explicit-save cards.
- C: drop the three dead fields from `handleSave`.
- E: correct the three stale texts.

**P1 — remove duplicates, no schema change**
- Delete `PreferencesMirrorCard`; move vibes & languages into the travel editor.
- Security 8 → 4 cards; discreet notifications in one place, linked from Privacy and Notifications.
- Username to Profile.
- Merge Verification, Your data, Association into Account (with redirects).

**P2 — consistent saving and the overviews**
- Save-on-change for all switches/chips; one Save bar on Dating.
- Notifications table.
- Privacy "Also shared" summary and the Who-sees-you / What-you-see split.
- Status lines at the top of Dating and Security.

**P3 — data model** (the three items above).

## Not changed

- The privacy visibility model and every server-side rule (`get_public_profile_safe`, stored keys).
- Profile page (`/user/:id`) and the inline avatar editor.
- Every existing `/settings/*` URL keeps working.
- Safety-adjacent copy rules: no decorative motion, no metaphors in empty states.

## Checks for each phase

- `src/components/profile/__tests__/ProfileEditor.test.tsx`, `settings/__tests__/*` (Settings, Privacy,
  SecurityOverview, Travel, DatingMatchingEditor), `e2e/profile-settings.spec.ts`,
  `e2e/email-transactional-settings.spec.ts`.
- New strings in all 11 locales; the dead-key check must pass when keys are removed.
- For each moved control: the old place shows state + link, and a test asserts the switch exists exactly
  once on `/settings`.
- Bug B gets a test: edit on Dating, click Travel, the edit is either saved or confirmed.
