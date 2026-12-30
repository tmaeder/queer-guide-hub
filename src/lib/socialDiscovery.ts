import { untypedRpc } from '@/integrations/supabase/untyped';

export type SocialErrorCode =
  | 'BLOCKED_PAIR'
  | 'NOT_PARTICIPANT'
  | 'WRONG_TURN'
  | 'ROOM_CLOSED'
  | 'CAPACITY_REACHED'
  | 'SHIELD_ACTIVE'
  | 'CONSENT_REQUIRED'
  | 'RATE_LIMITED'
  | 'STALE_VERSION'
  | 'FEATURE_DISABLED'
  | 'UNAUTHENTICATED'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'INVALID_MODE';

export interface SocialRpcError {
  code: SocialErrorCode | string;
  message: string;
  retryable: boolean;
}

export type SocialRpcResult<T> =
  { ok: true; data: T; error: null } | { ok: false; data: null; error: SocialRpcError };

export interface SocialRealtimeEvent<T extends Record<string, unknown> = Record<string, unknown>> {
  type: string;
  version: 1;
  event_id: string;
  occurred_at: string;
  actor_id: string | null;
  resource_id: string;
  payload: T;
}

export type PlaylistStatus =
  'pending' | 'active' | 'declined' | 'completed' | 'forfeited' | 'cancelled';

export interface PlaylistSession {
  id: string;
  conversation_id: string;
  inviter_id: string;
  invited_user_id: string;
  starter_id: string;
  status: PlaylistStatus;
  current_turn_id: string | null;
  current_position: number;
  turn_deadline: string | null;
  artifact: Record<string, unknown> | null;
  version: number;
}

type RpcArgs = Record<string, unknown>;

async function socialRpc<T>(name: string, args: RpcArgs): Promise<SocialRpcResult<T>> {
  const { data, error } = await untypedRpc(name, args);
  if (error) throw error;
  return data as SocialRpcResult<T>;
}

const key = () => crypto.randomUUID();

export const socialDiscoveryApi = {
  playlistInvite: (conversationId: string, idempotencyKey = key()) =>
    socialRpc<PlaylistSession>('playlist_invite', {
      p_conversation_id: conversationId,
      p_idempotency_key: idempotencyKey,
    }),
  playlistRespond: (sessionId: string, accept: boolean, idempotencyKey = key()) =>
    socialRpc<PlaylistSession>('playlist_respond', {
      p_session_id: sessionId,
      p_accept: accept,
      p_idempotency_key: idempotencyKey,
    }),
  playlistSubmitTrack: (input: {
    sessionId: string;
    expectedVersion: number;
    title: string;
    artist: string;
    durationMs?: number;
    artworkUrl?: string;
    providerRefs?: Record<string, string>;
    idempotencyKey?: string;
  }) =>
    socialRpc<PlaylistSession>('playlist_submit_track', {
      p_session_id: input.sessionId,
      p_expected_version: input.expectedVersion,
      p_title: input.title,
      p_artist: input.artist,
      p_duration_ms: input.durationMs ?? null,
      p_artwork_url: input.artworkUrl ?? null,
      p_provider_refs: input.providerRefs ?? {},
      p_idempotency_key: input.idempotencyKey ?? key(),
    }),
  playlistSkipTurn: (sessionId: string, expectedVersion: number, idempotencyKey = key()) =>
    socialRpc<PlaylistSession>('playlist_skip_turn', {
      p_session_id: sessionId,
      p_expected_version: expectedVersion,
      p_idempotency_key: idempotencyKey,
    }),
  playlistForfeit: (sessionId: string, idempotencyKey = key()) =>
    socialRpc<PlaylistSession>('playlist_forfeit', {
      p_session_id: sessionId,
      p_idempotency_key: idempotencyKey,
    }),

  coupleRequest: (partnerId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('couple_link_request', {
      p_partner_id: partnerId,
      p_idempotency_key: idempotencyKey,
    }),
  coupleRespond: (linkId: string, accept: boolean, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('couple_link_respond', {
      p_link_id: linkId,
      p_accept: accept,
      p_idempotency_key: idempotencyKey,
    }),
  coupleRevoke: (linkId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('couple_link_revoke', {
      p_link_id: linkId,
      p_idempotency_key: idempotencyKey,
    }),
  coupleSetDiscoveryMode: (
    linkId: string,
    mode: 'solo_only' | 'joint_only' | 'both',
    jointEnabled: boolean,
    acceptCouples: boolean,
    idempotencyKey = key(),
  ) =>
    socialRpc<Record<string, unknown>>('couple_set_discovery_mode', {
      p_link_id: linkId,
      p_mode: mode,
      p_joint_enabled: jointEnabled,
      p_accept_couples: acceptCouples,
      p_idempotency_key: idempotencyKey,
    }),

  wingRequest: (principalId: string, wingId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('wing_pair_request', {
      p_principal_id: principalId,
      p_wing_id: wingId,
      p_idempotency_key: idempotencyKey,
    }),
  wingRespond: (pairId: string, accept: boolean, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('wing_pair_respond', {
      p_pair_id: pairId,
      p_accept: accept,
      p_idempotency_key: idempotencyKey,
    }),
  wingRevoke: (pairId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('wing_pair_revoke', {
      p_pair_id: pairId,
      p_idempotency_key: idempotencyKey,
    }),
  wingRecommend: (pairId: string, candidateId: string, note?: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('wing_recommend_candidate', {
      p_pair_id: pairId,
      p_candidate_id: candidateId,
      p_note: note ?? null,
      p_idempotency_key: idempotencyKey,
    }),
  wingCandidateCards: async (pairId: string, limit = 40) => {
    const { data, error } = await untypedRpc('wing_candidate_cards', {
      p_pair_id: pairId,
      p_limit: limit,
    });
    if (error) throw error;
    return (data ?? []) as Array<{
      candidate_id: string;
      display_name: string | null;
      avatar_url: string | null;
      age_range: string | null;
    }>;
  },

  mixerCreate: (input: {
    title: string;
    cityId?: string;
    eventId?: string;
    groupId?: string;
    capacity?: number;
    minimumAge?: number;
    startsAt: string;
    idempotencyKey?: string;
  }) =>
    socialRpc<Record<string, unknown>>('mixer_create', {
      p_title: input.title,
      p_city_id: input.cityId ?? null,
      p_event_id: input.eventId ?? null,
      p_group_id: input.groupId ?? null,
      p_capacity: input.capacity ?? 50,
      p_minimum_age: input.minimumAge ?? null,
      p_starts_at: input.startsAt,
      p_idempotency_key: input.idempotencyKey ?? key(),
    }),
  mixerJoin: (roomId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('mixer_join', {
      p_room_id: roomId,
      p_idempotency_key: idempotencyKey,
    }),
  mixerLeave: (roomId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('mixer_leave', {
      p_room_id: roomId,
      p_idempotency_key: idempotencyKey,
    }),
  mixerOpenDm: (roomId: string, otherUserId: string, idempotencyKey = key()) =>
    socialRpc<{ conversation_id: string }>('mixer_open_dm', {
      p_room_id: roomId,
      p_other_user_id: otherUserId,
      p_idempotency_key: idempotencyKey,
    }),
  mixerClose: (roomId: string, idempotencyKey = key()) =>
    socialRpc<Record<string, unknown>>('mixer_close', {
      p_room_id: roomId,
      p_idempotency_key: idempotencyKey,
    }),

  patchLayoutSet: (
    patchId: string,
    position: number,
    pinned: boolean,
    visibility: 'private' | 'connections' | 'public',
    idempotencyKey = key(),
  ) =>
    socialRpc<Record<string, unknown>>('patch_layout_set', {
      p_patch_id: patchId,
      p_position: position,
      p_pinned: pinned,
      p_visibility: visibility,
      p_idempotency_key: idempotencyKey,
    }),

  safeSpaceAttest: (
    venueId: string,
    verdict: 'safe' | 'unsafe' | 'disputed',
    evidence: Record<string, unknown>,
    idempotencyKey = key(),
  ) =>
    socialRpc<Record<string, unknown>>('safe_space_attest', {
      p_venue_id: venueId,
      p_verdict: verdict,
      p_evidence: evidence,
      p_idempotency_key: idempotencyKey,
    }),
  travelShieldTripAdvisory: (tripId: string) =>
    socialRpc<{
      trip_id: string;
      high_risk: boolean;
      shield_will_activate_on_arrival: boolean;
      shield_active: false;
      safe_spaces: Array<Record<string, unknown>>;
    }>('travel_shield_trip_advisory', { p_trip_id: tripId }),
};
