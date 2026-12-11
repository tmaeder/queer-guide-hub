import { useSocialSummary } from '@/hooks/useSocialSummary';
import { sectionVisible, type ProfileLens } from '@/lib/profileLens';
import {
  friendsDisplay,
  groupsDisplay,
  type FriendsDisplay,
  type GroupsDisplay,
} from '@/lib/profileSocialDisplay';

export interface ProfileSocialSection<T> {
  /** undefined while a visitor's answer is still loading. */
  mode: T | undefined;
  /** Count for the 'count' mode; null when unknown or hidden. */
  count: number | null;
}

export interface ProfileSocialDisplay {
  friends: ProfileSocialSection<FriendsDisplay>;
  groups: ProfileSocialSection<GroupsDisplay>;
}

/**
 * How the profile's Friends and Groups sections render for this viewer.
 *
 * Owner: their own view lists everything; a preview lens applies their
 * social_visibility tier and display choices from privacy_settings.
 * Visitor: the server decides (get_user_social_counts); NULL means hidden.
 */
export function useProfileSocialDisplay(
  userId: string,
  isOwnProfile: boolean,
  lens: ProfileLens,
  privacySettings: Record<string, unknown>,
): ProfileSocialDisplay {
  const { data, isLoading } = useSocialSummary(userId);
  const friendsCount = data?.friends ?? null;
  const groupsCount = data?.groups ?? null;

  if (isOwnProfile) {
    if (lens === 'you') {
      return {
        friends: { mode: 'list', count: friendsCount },
        groups: { mode: 'list', count: groupsCount },
      };
    }
    const tier = sectionVisible(
      privacySettings.social_visibility as string | undefined,
      lens,
      'community',
    );
    return {
      friends: { mode: tier ? friendsDisplay(privacySettings) : 'hidden', count: friendsCount },
      groups: { mode: tier ? groupsDisplay(privacySettings) : 'hidden', count: groupsCount },
    };
  }

  if (isLoading) {
    return { friends: { mode: undefined, count: null }, groups: { mode: undefined, count: null } };
  }
  return {
    friends: { mode: data?.friendsDisplay ?? 'hidden', count: friendsCount },
    groups: { mode: data?.groupsDisplay ?? 'hidden', count: groupsCount },
  };
}
