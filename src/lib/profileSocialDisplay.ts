/**
 * What a member's profile shows about their friends and groups.
 *
 * Who may see it is privacy_settings.social_visibility; WHAT is shown is these
 * two keys. The server (api_private.profile_social_access in
 * 99991797025820_profile_social_display.sql) reads the same keys with the same
 * defaults — keep the two in sync.
 *
 * A friend list names other people, so the server lists only friends who would
 * let the viewer see their own friends (get_user_friends).
 */
export type FriendsDisplay = 'list' | 'count' | 'hidden';
export type GroupsDisplay = 'list' | 'count' | 'hidden';

export const FRIENDS_DISPLAYS: readonly FriendsDisplay[] = ['list', 'count', 'hidden'];
export const GROUPS_DISPLAYS: readonly GroupsDisplay[] = ['list', 'count', 'hidden'];

export function friendsDisplay(ps: Record<string, unknown> | null | undefined): FriendsDisplay {
  const v = ps?.friends_display;
  return v === 'list' || v === 'hidden' ? v : 'count';
}

export function groupsDisplay(ps: Record<string, unknown> | null | undefined): GroupsDisplay {
  const v = ps?.groups_display;
  return v === 'count' || v === 'hidden' ? v : 'list';
}
