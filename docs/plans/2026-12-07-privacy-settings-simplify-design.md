# Privacy & visibility settings — simplify

Status: approved 2026-12-07.

## Problem

`/settings/privacy` asks 12 questions with 4 choices each (whole profile + 11 field rows), then a list of
switches. "Whole profile" is a ceiling: the field rows can only narrow it (`get_public_profile_safe`
checks `profile_visibility` first). So when the profile is **Private**, all 11 rows do nothing — and so do
**Open web** (needs a public profile) and **Decorate my avatar** (only the owner would see it) — yet the page
still shows them as live controls.

## Design

1. **One main question: "Who can see your profile"** — Everyone · Members · Friends · Only me
   (stored values `public` / `community` / `friends` / `private`, unchanged). Under "Only me": one line,
   "Members still see your username, avatar and join date."
2. **Four grouped rows ("Fine-tune")**, each offering only levels at or below the main one:

   | Row | Writes keys | Default |
   |---|---|---|
   | About you | `pronouns_visibility`, `flags_visibility`, `location_visibility`, `interests_visibility` | Everyone (interests: Members) |
   | Identity & relationships | `identity_visibility`, `relationships_visibility` | as today |
   | Activity | `contributions_visibility`, `travel_visibility`, `social_visibility` | as today |
   | Contact | `contact_visibility` | Friends |

   - Picking a level writes it to every key in the row. Keys stay as they are; server rules do not change.
   - A row whose keys disagree shows **Custom** until a level is picked.
   - A key stored above the main level is shown at the level it really gets (the server already caps it).
3. **Switches** below, disabled with a one-line reason when they cannot apply:
   - Decorate my avatar — off when Only me.
   - Open web — needs Everyone.
   - Share birthday with friends — unchanged.
   - **Show my recent activity** — `activity_visibility`, split out of the Activity row and off by default.
     Folding it into Activity would publish the feed the moment someone sets Activity to Members.
4. **Only me hides the Fine-tune rows** instead of showing four controls that do nothing.

## Not changed

Stored keys, defaults, `get_public_profile_safe` and every other server-side visibility rule. This is a
settings-page change only.
