// Supabase Realtime Presence helpers — channel naming + visibility gating.
//
// This module owns the channel-name contract and the privacy gate logic, so
// new presence-aware features (groups, conversations, discovery) all reach
// for the same primitives.

// The global online dot is NOT a channel scope: it is the server-checked
// heartbeat (touch_online_heartbeat / get_online_members), because on a channel
// the presence key is client-chosen and anyone could appear online as anyone.
export type PresenceScope = 'group' | 'conversation' | 'discovery';

export interface PresenceVisibility {
  /** Online dot shown to every signed-in member; server-checked heartbeat, not a channel. */
  global_dot: boolean;
  in_directory: boolean;
  in_groups: boolean;
  in_discovery: boolean;
  /**
   * Friends-only online status. NOT on a Realtime channel: it goes through the
   * server-checked heartbeat (touch_online_heartbeat / get_online_friends),
   * because a channel filter in the browser would still let anyone read it.
   */
  to_friends: boolean;
}

export const DEFAULT_PRESENCE_VISIBILITY: PresenceVisibility = {
  global_dot: false,
  in_directory: false,
  in_groups: false,
  in_discovery: false,
  to_friends: false,
};

export function channelName(scope: PresenceScope, id?: string): string {
  switch (scope) {
    case 'group':
      if (!id) throw new Error('group presence requires a group id');
      return `presence:group:${id}`;
    case 'conversation':
      if (!id) throw new Error('conversation presence requires a conversation id');
      return `presence:conversation:${id}`;
    case 'discovery':
      if (!id) throw new Error('discovery presence requires a city id');
      return `presence:discovery:${id}`;
  }
}

/**
 * Decide whether the current user should *broadcast* their presence on a
 * given scope. Reading the channel (seeing others) is always allowed — only
 * appearing requires opt-in. This pairs with profile_status_v on the server:
 * even if a stale client broadcasts, other clients won't render a status
 * unless the row exists in the view.
 */
export function shouldBroadcast(
  scope: PresenceScope,
  visibility: PresenceVisibility | null | undefined,
): boolean {
  if (!visibility) return false;
  switch (scope) {
    case 'group':
      return Boolean(visibility.in_groups);
    case 'conversation':
      // Conversation presence is always-on for participants — the act of
      // being in a thread already implies presence to the other party.
      return true;
    case 'discovery':
      return Boolean(visibility.in_discovery);
  }
}
