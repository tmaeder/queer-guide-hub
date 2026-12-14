import type { ReactNode } from 'react';
import type { ProfileEditorSection } from '@/lib/profileEditing';
import { SecureProfileViewer } from '@/components/profile/SecureProfileViewer';
import { ActivityStrip } from '@/components/profile/ActivityStrip';
import { GapPromptCard } from '@/components/profile/GapPromptCard';
import { PhotoGallery } from '@/components/profile/PhotoGallery';
import { BodyProfileCard } from '@/components/profile/BodyProfileCard';
import { ProfileInterests } from '@/components/profile/ProfileInterests';
import { UserPostsList } from '@/components/posts/UserPostsList';
import { Button } from '@/components/ui/button';
import { getProfileGap } from '@/lib/profileGaps';
import { previewFilterProfile, sectionVisible, type ProfileLens } from '@/lib/profileLens';
import { useTranslation } from 'react-i18next';

interface OverviewTabProps {
  profile: Record<string, unknown>;
  isOwnProfile: boolean;
  lens?: ProfileLens;
  onPostsClick?: () => void;
  onEdit?: (section: ProfileEditorSection, privacyField?: string) => void;
  /** The inline avatar editor, when open. */
  editor?: ReactNode;
  /** Owner-only figures, at the top of the side column. */
  stats?: ReactNode;
  /** Events the member chose to feature. */
  events?: ReactNode;
}

export function OverviewTab({
  profile,
  isOwnProfile,
  lens = 'you',
  onPostsClick,
  onEdit,
  editor,
  stats,
  events,
}: OverviewTabProps) {
  const { t } = useTranslation();
  const ownView = isOwnProfile && lens === 'you';
  const handle = profile.username ? `@${profile.username as string}` : null;
  // One nudge at most, and only when it names a specific gap.
  const hasGap = ownView && !editor && getProfileGap(profile) !== null;
  const privacy = (profile.privacy_settings ?? {}) as Record<string, unknown>;

  // Other profiles rely on the activity RPC's server gate. The owner's
  // audience preview must not use the owner's privileged activity response.
  const activityVisible =
    !isOwnProfile ||
    sectionVisible(privacy.activity_visibility as string | undefined, lens, 'private');

  // Photos sit beside the avatar as part of who you are, under the same
  // audience setting that gated them when they lived on the Activity tab.
  const photosVisible = sectionVisible(
    privacy.contributions_visibility as string | undefined,
    isOwnProfile ? lens : 'community',
    'public',
  );

  // Owner previews mirror get_public_profile_safe's interests block; other
  // viewers are gated server-side by get_member_interests.
  const interestsSetting =
    typeof privacy.interests_visibility === 'string'
      ? privacy.interests_visibility
      : typeof privacy.interests_public === 'boolean'
        ? privacy.interests_public
          ? 'public'
          : 'private'
        : undefined;
  const interestsVisible = !isOwnProfile || sectionVisible(interestsSetting, lens, 'community');

  return (
    <div className="flex flex-col gap-6">
      {ownView && editor}
      {hasGap && <GapPromptCard profile={profile} />}

      {/* Two columns on wide screens: what the member does on the left, the
          facts about them on the right. The facts column collapses away when
          it has nothing in it, so a sparse profile stays one column. */}
      <div className="grid gap-6 lg:items-start lg:has-[>aside>*]:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Most members never write a bio; say so instead of an empty page.
              The header carries the Say hi button. */}
          {!isOwnProfile && !profile.bio && (
            <p className="rounded-container border border-dashed border-border p-6 text-body-lg text-muted-foreground">
              {t('profile.noBio', '{{name}} hasn’t written a bio yet. Say hi and ask.', {
                name: handle ?? t('profile.thisMember', 'This member'),
              })}
            </p>
          )}

          {photosVisible && (
            <PhotoGallery userId={profile.user_id as string} isOwnProfile={ownView} hideWhenEmpty />
          )}

          {events}

          {/* The newest posts, so a profile reads as someone active; the rest
              live on the Posts tab. Absent when there are none. */}
          {photosVisible && (
            <UserPostsList
              userId={profile.user_id as string}
              isOwnProfile={ownView}
              limit={2}
              heading={
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="font-sans text-title font-bold">
                    {t('profile.posts.latest', 'Latest posts')}
                  </h3>
                  {onPostsClick && (
                    <Button variant="ghost" size="sm" onClick={onPostsClick}>
                      {t('profile.posts.all', 'All posts')}
                    </Button>
                  )}
                </div>
              }
            />
          )}

          {/* Absent when empty, for everyone: absence reads as "nothing yet" or
              "not shared", which an empty card only restated. */}
          {activityVisible && <ActivityStrip userId={profile.user_id as string} hideWhenEmpty />}
        </div>

        <aside className="flex min-w-0 flex-col gap-6 empty:hidden">
          {stats}
          <ProfileInterests
            userId={profile.user_id as string}
            ownView={ownView}
            visible={interestsVisible}
          />
          <SecureProfileViewer
            profile={isOwnProfile ? previewFilterProfile(profile, lens) : profile}
            isOwnProfile={ownView}
            onEdit={ownView ? onEdit : undefined}
          />
          <BodyProfileCard
            userId={profile.user_id as string}
            ownerLens={isOwnProfile ? lens : undefined}
          />
        </aside>
      </div>
    </div>
  );
}
