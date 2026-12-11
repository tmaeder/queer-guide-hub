import { useTranslation } from 'react-i18next';
import { GroupsTab } from '@/components/profile/tabs/GroupsTab';
import { FriendsSection } from '@/components/profile/tabs/FriendsSection';
import { ContributionsTab } from '@/components/profile/tabs/ContributionsTab';
import { useProfileSocialDisplay } from '@/hooks/useProfileSocialDisplay';
import type { ProfileLens } from '@/lib/profileLens';

interface ActivityTabProps {
  userId: string;
  isOwnProfile: boolean;
  lens?: ProfileLens;
  privacySettings?: Record<string, unknown>;
}

/** Friends, groups and contributions on one tab — what this person does in the community. */
export function ActivityTab(props: ActivityTabProps) {
  const { t } = useTranslation();
  const lens = props.lens ?? 'you';
  const display = useProfileSocialDisplay(
    props.userId,
    props.isOwnProfile,
    lens,
    props.privacySettings ?? {},
  );
  // A visitor sees no heading for what the member hid; the owner does, with a
  // note and a link to change it.
  const showFriends =
    props.isOwnProfile ||
    (display.friends.mode !== undefined &&
      display.friends.mode !== 'hidden' &&
      (display.friends.mode === 'list' || (display.friends.count ?? 0) > 0));
  const showGroups = props.isOwnProfile || display.groups.mode !== 'hidden';
  return (
    <div className="flex flex-col gap-8">
      {showFriends && (
        <section aria-labelledby="activity-friends" className="flex flex-col gap-4">
          <h3 id="activity-friends" className="font-sans text-title font-bold">
            {t('profile.tabs.friends', 'Friends')}
          </h3>
          <FriendsSection
            userId={props.userId}
            isOwnProfile={props.isOwnProfile}
            display={display.friends}
            previewing={props.isOwnProfile && lens !== 'you'}
          />
        </section>
      )}
      {showGroups && (
        <section aria-labelledby="activity-groups" className="flex flex-col gap-4">
          <h3 id="activity-groups" className="font-sans text-title font-bold">
            {t('profile.tabs.groups', 'Groups')}
          </h3>
          <GroupsTab {...props} />
        </section>
      )}
      <ContributionsTab {...props} />
    </div>
  );
}
