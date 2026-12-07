# Avatar + pride flags + hanky code — design

Status: approved 2026-12-07. Not built.

## Goal

Bring a member's avatar, their chosen pride flags and their worn hanky code together on one
playful mark, shown wherever a member's avatar appears.

## What exists today

| Piece  | Storage                                                    | Rendered by                       | Who can see it                                                            |
| ------ | ---------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------- |
| Avatar | `profiles.avatar_config` (BigHeads) → SVG in `avatar_url`  | `AvatarDisplay` (4), `ui/avatar` (53) | Everyone                                                                  |
| Flags  | `profiles.identity_flags` (max 8)                          | `FlagChipRow` in `ProfileHeader`  | `privacy_settings.flags_visibility` tier (public/community/friends/private) |
| Hanky  | `user_hanky_signals` (variant + side, consent-logged)      | `HankyWorn` / `HankyPocket`       | RLS `user_hanky_signals_members_read`: opted-in 18+ viewer and wearer     |

## Decisions

1. **Scope:** everywhere a member avatar shows.
2. **Flags on the avatar are opt-in**, off by default.
3. **Look: ring and pin.** Flags as concentric rings around the avatar circle; hanky as a pocket
   pinned bottom-right.
4. **Hanky reach:** every surface where RLS lets the viewer see it.

## Look

- **Flag ring:** up to 3 of the member's flags as concentric 2.5px rings, in the member's own
  order. Below 32px: one 4px ring of the first flag only.
- **Hanky pin:** the existing `HankyPocket` SVG at ~30% of avatar size, bottom-right, fold on the
  worn side (left = top, right = bottom, both). Several colours → one pocket, viewer's matching
  colour first, total in the accessible name. Hidden below 32px.
- **Rendered at view time only.** Never baked into `avatar_url`, never emitted in crawler HTML
  (`functions/_lib/detail.ts` unchanged).
- **Not colour-only:** accessible name, e.g. "Alex · flags: Progress, Trans · hanky: navy, top".
  Tapping the pin opens a popover with the same text.
- Flag colours are the existing allowlisted flag palette (`FlagSwatch`); no new tokens.

## Data and privacy

- Opt-ins live in `profiles.privacy_settings` jsonb: `flags_on_avatar` (default false),
  `hanky_on_avatar` (default true for new wearers; see notice below). No new column, no grant change.
- **Flags:** new SECURITY DEFINER RPC `avatar_flags(p_user_ids uuid[])`, max ~100 ids. Returns a
  member's flags only when `flags_on_avatar = true` and the caller passes that member's
  `flags_visibility` tier (anon → `public` only; `friends` → friendship check; `private` → never).
  Revoke from PUBLIC; grant to anon + authenticated.
- **Hanky:** plain `select … from user_hanky_signals where user_id in (…) and revoked_at is null`.
  RLS already filters to opted-in viewer + opted-in wearer, so no rule is copied. Client drops
  wearers whose `hanky_on_avatar = false` — this needs that flag readable, so include it in the
  `avatar_flags` RPC output rather than widening `profiles` grants.
- **One hook per list:** `useAvatarDecor(userIds)` → 2 requests per list, not per avatar.

## Rollout

New `MemberAvatar` component = `AvatarDisplay` + ring + pin, taking `userId`.

Phase 1:

1. `ProfileHeader` (the labelled `FlagChipRow` stays)
2. `UserDirectoryGrid`, `TravelMeetCard`, intimate discovery cards
3. `InboxRailItem`, `MessageItem`
4. `GroupMembersList`, `GroupPostCard`, `PostCard`, `CommentsSection`

Never decorated: admin screens, personalities, competitions, your own nav avatar
(`NavTab`, `YouMenu`, `IdentityRow`).

## Settings

- Settings → Identity, under the flag picker: switch "Show my flags on my avatar", with one line
  naming who sees it (from `flags_visibility`).
- Hanky picker: one line, "Your pocket shows on your avatar to other opted-in 18+ members."
- **Existing wearers** consented to the same audience but not this surface: one-time notice on next
  visit with "Hide from avatar" (sets `hanky_on_avatar = false`).

## Tests

- Unit: `avatarConfigToSvg` / `avatar_url` generation never includes flags or hanky.
- SQL: `avatar_flags` returns nothing for opt-out, `private`, `friends` to a non-friend, and
  `community` to anon.
- E2E: an anon-rendered page with an opted-in member shows a ring (if `public`) and no pin.

## Estimate

~1.5 days: 0.5 RPC + hook + component, 0.5 phase-1 swaps, 0.5 settings + tests.

## Changes made during implementation (2026-12-07)

Approved before the build (plan: `docs/superpowers/plans/2026-12-07-avatar-flag-ring-hanky-pin.md`):

1. Hanky on the avatar is opt-in too (off by default), so existing wearers see no change and need no notice.
2. The flags switch lives in Settings → Privacy (that tab autosaves `privacy_settings`).
3. The ring is one band with one sector per flag, each showing that flag's stripes.
4. No tap popover on the pin (it sits inside link-overlay cards); `title` + `sr-only` label instead.
5. Pin top-right (verified badge and camera button use bottom-right).
6. Phase 1 is six surfaces: profile header, member directory, chat messages, group members, posts, comments.

Found in review:

7. **The hanky opt-in is `intimate_profiles.hanky_on_avatar`, not `privacy_settings.hanky_on_avatar`.** Measured on prod: `authenticated` can read `profiles.privacy_settings` for any public or community profile, so a key there would tell every signed-in member that someone wears a hanky code. `intimate_profiles` is readable only by the owner and eligible intimate members. The switch sits next to the hanky picker (Settings → Dating), shown only to members wearing at least one colour.
8. **`avatar_decor` returns `show_hanky` only to viewers who pass `api_private.is_intimate_eligible`** (the same predicate RLS uses), and only for wearers whose intimate profile is opted in and approved. The colours still come from `user_hanky_signals` under its own RLS.
9. Avatars under 32px are decorative only: one flag, no pin, no screen-reader label (a chat would otherwise announce the flag on every message).
10. The pin's fold shows the first colour's own side, so it never claims "both" for two colours worn on different sides.
11. Cached decor is removed on sign-out and account switch; a missing RPC (PGRST202) is not retried; `hanky_on_avatar` is read in its own query that degrades to "off" if the column is not there yet.

Not built, follow-ups: label wording translated beyond flag names; the viewer's matching hanky colour first; surfaces without a user id at the avatar (inbox, travel-meet, group posts, discovery).

## One switch (2026-12-07)

The owner chose one switch for both decorations: `privacy_settings.decorate_avatar` (absent = off), "Decorate my avatar" in Settings → Privacy. It replaces `privacy_settings.flags_on_avatar` and `intimate_profiles.hanky_on_avatar` (decision 7); migration `99991796683258_avatar_decor_one_switch` carries either old switch over and drops the column.

Storing it in `privacy_settings` reveals only "decorate my avatar", the same bit `flags_on_avatar` already exposed, not hanky participation. The gating is unchanged: the flag ring still follows profile and flags visibility; `show_hanky` still needs an eligible viewer (`api_private.is_intimate_eligible`) and an opted-in, approved intimate profile; colours are still read from `user_hanky_signals` under its own RLS. The hanky card in Settings → Dating now points to the Privacy switch instead of carrying its own, and decision 11's separate `hanky_on_avatar` query is gone.
