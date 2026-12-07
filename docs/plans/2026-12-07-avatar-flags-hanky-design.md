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
