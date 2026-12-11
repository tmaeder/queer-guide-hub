import { useSocialSummary } from '@/hooks/useSocialSummary';
import { sectionVisible, type ProfileLens } from '@/lib/profileLens';
import { groupsDisplay, type GroupsDisplay } from '@/lib/profileSocialDisplay';

export interface ProfileGroupsDisplay {
  /** undefined while a visitor's answer is still loading. */
  mode: GroupsDisplay | undefined;
  /** Group count for the 'count' mode; null when unknown or hidden. */
  count: number | null;
}

/**
 * How the profile's Groups section renders for this viewer.
 *
 * Owner: their own view lists everything; a preview lens applies their
 * social_visibility tier and groups_display choice from privacy_settings.
 * Visitor: the server decides (get_user_social_counts); NULL means hidden.
 */
export function useProfileGroupsDisplay(
  userId: string,
  isOwnProfile: boolean,
  lens: ProfileLens,
  privacySettings: Record<string, unknown>,
): ProfileGroupsDisplay {
  const { data, isLoading } = useSocialSummary(userId);
  const count = data?.groups ?? null;

  if (isOwnProfile) {
    if (lens === 'you') return { mode: 'list', count };
    const tier = sectionVisible(
      privacySettings.social_visibility as string | undefined,
      lens,
      'community',
    );
    return { mode: tier ? groupsDisplay(privacySettings) : 'hidden', count };
  }

  if (isLoading) return { mode: undefined, count: null };
  return { mode: data?.groupsDisplay ?? 'hidden', count };
}
