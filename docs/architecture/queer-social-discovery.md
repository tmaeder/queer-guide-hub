# Queer social discovery contracts

The implementation is an additive Supabase/Postgres extension. All six slices are off by default in `social_feature_flags`; `kill_switch=true` always wins. Existing conversations and legacy public chat attachments remain readable.

## Identity and authorization

- Public RPC inputs and Realtime actors are Auth user IDs (`profiles.user_id`).
- Intimate tables continue to use `profiles.id`. `profile_id_for_uid` and `profile_uid_for_id` are the only bridges.
- Likes and passes are written through `intimate_like` and `intimate_pass`; direct authenticated INSERT/DELETE grants are removed.
- `can_message` is evaluated on every message INSERT. It rejects blocks, suspended/banned profiles, ended intimate consent and mixers that are closed or past `ends_at`.
- Blocks and unilateral couple/wing revocations are evaluated at read/write time. Cleanup and Realtime delivery are not authorization layers.

## RPC envelope

Every new mutation takes an idempotency key and returns:

```ts
type Result<T> =
  | { ok: true; data: T; error: null }
  | { ok: false; data: null; error: { code: string; message: string; retryable: boolean } };
```

Stable safety codes are `BLOCKED_PAIR`, `NOT_PARTICIPANT`, `WRONG_TURN`, `ROOM_CLOSED`, `CAPACITY_REACHED`, `SHIELD_ACTIVE`, `CONSENT_REQUIRED`, `RATE_LIMITED`, and `STALE_VERSION`. `FEATURE_DISABLED`, `UNAUTHENTICATED`, `INVALID_IDEMPOTENCY_KEY`, and `INVALID_MODE` cover platform errors.

RPC responses and an authoritative refetch win over Realtime. Durable updates are published from `social_realtime_events` and the source tables. Broadcast is reserved for typing, room-presence hints and `playlist.turn_drafting`.

```ts
interface SocialRealtimeEvent {
  type: string;
  version: 1;
  event_id: string;
  occurred_at: string;
  actor_id: string | null;
  resource_id: string;
  payload: Record<string, unknown>;
}
```

## Playlist state machine

`pending -> active -> completed` is the successful path; `declined`, `forfeited`, and `cancelled` are terminal. Track submissions lock the session row and require the expected version and current turn. A submission advances the 1–5 position and gives the other participant a new 48-hour deadline. A skip hands over the current position without consuming it, so the artifact still contains five tracks. Skips are unlimited. Normal messaging never depends on playlist state.

## Pair and wing safety

A pair card exists only when the link is accepted and not revoked, both partners enable joint discovery, both select `joint_only` or `both`, the viewer opts into couple profiles, every account is eligible and approved, and no block exists across the viewer or pair. The legacy scalar discovery RPC remains available; pair cards require `people_discovery_cards` or `includeCouples` in the SPA hook.

Wing delegation is recommendation-only. No wing RPC can like, pass, match or message for the principal. Candidate cards must be reduced to fields already returned by discovery; intimate fields and exact location are never exposed.

## Mixers and expiry

A room belongs to exactly one city, event or community group and exactly one group conversation. `ends_at` is fixed to `starts_at + 48 hours`. Joining is explicit and checks node eligibility, account moderation, blocks, capacity, and age. `can_message` evaluates room state and `ends_at` synchronously, so a late cleanup job cannot extend access. Mixer DMs are permanent, block-aware direct conversations and are limited to five new opens per hour per actor.

## Travel Shield and safe spaces

`presence_upsert_v2` delegates snapping to the existing server-side presence function, evaluates the jurisdiction, persists `user_discovery_safety_state`, and returns shield state plus nearby qualified venues. In a high-risk jurisdiction an explicit live presence activates the shield, switches location visibility off, and removes that user from every dating/travel/nearby result. `presence_clear` immediately deletes presence and marks the shield panic-cleared. Planned trips do not activate the state.

A venue qualifies with two distinct trusted attestations not older than 180 days or one active moderator/verified-organization attestation. Any active unsafe/disputed attestation, revocation, expiry, closure, duplicate status, or jurisdiction gate disqualifies it at query time.

## Private media and capture risk

New chat media uses the private `chat-private` bucket with `{user_id}/{conversation_id}/{object_id}` paths. Messages store the object ID/path, not a URL. The SPA requests a five-minute signed URL after the storage SELECT policy confirms active conversation access. Closing a mixer or intimate thread revokes reads immediately, retains encrypted objects for seven days, then the service-authenticated `social-media-cleanup` function removes the storage object and metadata unless `moderation_hold=true`.

The web client watermarks sensitive images, disables drag, and blurs the expanded image when the document backgrounds. Browsers cannot prevent screenshots; UI copy must say this plainly.

Future native clients implement the same server authorization plus:

- iOS: observe `UIScreen.capturedDidChangeNotification`; cover/blur sensitive views while `UIScreen.main.isCaptured`, and replace content in the app-switcher snapshot.
- Android: set `WindowManager.LayoutParams.FLAG_SECURE` on intimate and mixer media screens and clear it only after leaving those screens.

These native flags are deterrence controls, not substitutes for consent, authorization, reporting, or retention enforcement.
