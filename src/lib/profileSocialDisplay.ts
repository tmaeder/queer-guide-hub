/**
 * What a member's profile shows about their friends and groups.
 *
 * Who may see it is privacy_settings.social_visibility; WHAT is shown is these
 * two keys. The server (api_private.profile_social_access in
 * 99991797022792_profile_social_display.sql) reads the same keys with the same
 * defaults — keep the two in sync.
 *
 * There is no friend list on purpose: a list of names would out the friends.
 */
export type FriendsDisplay = 'count' | 'hidden';
export type GroupsDisplay = 'list' | 'count' | 'hidden';

export const FRIENDS_DISPLAYS: readonly FriendsDisplay[] = ['count', 'hidden'];
export const GROUPS_DISPLAYS: readonly GroupsDisplay[] = ['list', 'count', 'hidden'];

export function friendsDisplay(ps: Record<string, unknown> | null | undefined): FriendsDisplay {
  const v = ps?.friends_display;
  return v === 'hidden' ? 'hidden' : 'count';
}

export function groupsDisplay(ps: Record<string, unknown> | null | undefined): GroupsDisplay {
  const v = ps?.groups_display;
  return v === 'count' || v === 'hidden' ? v : 'list';
}
