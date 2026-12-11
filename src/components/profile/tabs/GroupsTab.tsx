import { profileEditPath } from '@/lib/profileEditing';
import { GroupCard } from '@/components/groups/GroupCard';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Users } from '@/components/icons';
import type { ProfileLens } from '@/lib/profileLens';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useUserGroups } from '@/hooks/useUserGroups';
import { useProfileSocialDisplay } from '@/hooks/useProfileSocialDisplay';
import { useGroups, type Group } from '@/hooks/useGroups';
import { useTranslation } from 'react-i18next';

interface GroupsTabProps {
  userId: string;
  isOwnProfile: boolean;
  lens?: ProfileLens;
  privacySettings?: Record<string, unknown>;
}

/** Groups this user belongs to — also a discovery surface (viewers can join). */
export function GroupsTab({
  userId,
  isOwnProfile,
  lens = 'you',
  privacySettings = {},
}: GroupsTabProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const { groups: userGroups, isLoading } = useUserGroups(userId);
  // Hydrate against the viewer's own group list so join/leave state is accurate.
  const {
    groups: viewerGroups,
    joinGroup,
    requestJoin,
    leaveGroup,
    isJoining,
    isRequesting,
    isLeaving,
  } = useGroups();

  // What the member chose to show (list / count / hidden), for this viewer.
  const display = useProfileSocialDisplay(userId, isOwnProfile, lens, privacySettings).groups;
  if (display.mode === 'hidden') {
    return (
      <p className="py-8 text-center text-13 text-muted-foreground">
        {t('profile.groups.hidden', 'Groups hidden at this visibility.')}{' '}
        {isOwnProfile && (
          <LocalizedLink to={profileEditPath(userId, 'privacy')} className="underline">
            {t('profile.privacySettings', 'Privacy settings')}
          </LocalizedLink>
        )}
      </p>
    );
  }
  if (display.mode === 'count') {
    const n = display.count ?? 0;
    return (
      <p className="text-15 text-muted-foreground">
        {n === 0
          ? t('profile.groups.countNone', 'Not in any public groups.')
          : n === 1
            ? t('profile.groups.countOne', 'Member of 1 group.')
            : t('profile.groups.countMany', {
                count: n,
                defaultValue: 'Member of {{count}} groups.',
              })}{' '}
        {isOwnProfile && (
          <LocalizedLink to={profileEditPath(userId, 'privacy')} className="underline">
            {t('profile.privacySettings', 'Privacy settings')}
          </LocalizedLink>
        )}
      </p>
    );
  }

  if (isLoading || display.mode === undefined) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-40 rounded-container bg-card" />
        ))}
      </div>
    );
  }

  if (userGroups.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={
          isOwnProfile
            ? t('profile.groups.ownEmptyTitle', "You haven't joined any groups yet")
            : t('profile.groups.emptyTitle', 'No groups yet')
        }
        description={
          isOwnProfile
            ? t('profile.groups.ownEmptyDescription', 'Find a community that fits you.')
            : t('profile.groups.emptyDescription', 'This member has not joined any public groups.')
        }
        mood={isOwnProfile ? 'encouraging' : 'neutral'}
        primaryAction={
          isOwnProfile
            ? {
                label: t('profile.groups.find', 'Find groups'),
                onClick: () => navigate('/meet/groups'),
              }
            : undefined
        }
      />
    );
  }

  const viewerById = new Map(viewerGroups.map((g) => [g.id, g]));

  return (
    <div className="flex flex-col gap-4">
      {isOwnProfile && lens === 'you' && (
        <Button asChild variant="outline" className="self-start">
          <LocalizedLink to="/meet/groups?tab=mine">
            {t('profile.groups.manage', 'Manage my groups')}
          </LocalizedLink>
        </Button>
      )}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {userGroups.map((ug) => {
          const hydrated =
            viewerById.get(ug.id) ??
            ({
              ...ug,
              rules: null,
              created_by: '',
              created_at: ug.joinedAt ?? '',
              updated_at: '',
            } as Group);
          return (
            <GroupCard
              key={ug.id}
              group={hydrated}
              isAuthenticated={!!user}
              onJoin={joinGroup}
              onRequestJoin={(id) => requestJoin({ groupId: id })}
              onLeave={leaveGroup}
              isJoining={isJoining}
              isRequesting={isRequesting}
              isLeaving={isLeaving}
            />
          );
        })}
      </div>
    </div>
  );
}
