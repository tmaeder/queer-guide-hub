import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { useState, useMemo, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GroupCard } from '@/components/groups/GroupCard';
import { GroupInvitationReview } from '@/components/groups/GroupInvitationReview';
import { GroupDiscoveryRail } from '@/components/groups/GroupDiscoveryRail';
import { GroupDiscoveryOpening } from '@/components/groups/GroupDiscoveryOpening';
import { CreateGroupDialog } from '@/components/groups/CreateGroupDialog';
import { GroupFilters } from '@/components/groups/GroupFilters';
import { useGroups } from '@/hooks/useGroups';
import { useRecommendedGroups } from '@/hooks/useRecommendedGroups';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import {
  Users,
  Search,
  TrendingUp,
  Sparkles,
  Star,
  Shield,
  Clock,
  LogIn,
} from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/EmptyState';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';

const GRID = 'grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

/** A titled grid on the My Groups tab; renders nothing when it has no groups. */
function MyGroupsSection({
  title,
  icon,
  count,
  children,
}: {
  title: string;
  icon: ReactNode;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="flex items-center gap-2 font-sans text-title font-bold">
        {icon}
        {title}
        <span className="tabular-nums text-muted-foreground">{count}</span>
      </h2>
      <div className={GRID}>{children}</div>
    </section>
  );
}

export default function Groups() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const {
    groups,
    userGroups,
    isLoading,
    isLoadingUserGroups,
    createGroup,
    isCreating,
    joinGroup,
    isJoining,
    requestJoin,
    isRequesting,
    leaveGroup,
    isLeaving,
  } = useGroups();
  const [searchParams, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  // The tab lives in the URL (?tab=mine | ?tab=popular) so reload and shared
  // links keep it; /my-groups redirects here with ?tab=mine.
  const tabParam = searchParams.get('tab');
  const wantsMine = tabParam === 'mine';
  const activeTab =
    wantsMine && user ? 'my-groups' : tabParam === 'popular' ? 'popular' : 'discover';
  const setActiveTab = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === 'my-groups') next.set('tab', 'mine');
    else if (value === 'popular') next.set('tab', 'popular');
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  };
  const signInHref = `/auth?redirect=${encodeURIComponent(pathname + (searchParams.size ? `?${searchParams}` : ''))}`;
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilters, setActiveFilters] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);

  const filteredGroups = useMemo(() => {
    let filtered = groups;
    if (searchQuery) {
      filtered = filtered.filter(
        (g) =>
          g.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          g.description?.toLowerCase().includes(searchQuery.toLowerCase()),
      );
    }
    if (selectedTags.length > 0) {
      filtered = filtered.filter(
        (g) => g.tags?.length && selectedTags.every((t) => g.tags?.includes(t)),
      );
    }
    if (activeFilters.length > 0) {
      filtered = filtered.filter((g) =>
        activeFilters.every((f) => {
          switch (f) {
            case 'public':
              return !g.is_private;
            case 'private':
              return g.is_private;
            case 'small':
              return g.member_count < 50;
            case 'medium':
              return g.member_count >= 50 && g.member_count <= 200;
            case 'large':
              return g.member_count > 200;
            default:
              return true;
          }
        }),
      );
    }
    return filtered;
  }, [groups, searchQuery, selectedTags, activeFilters]);

  const hasActiveFilters = !!searchQuery || selectedTags.length > 0 || activeFilters.length > 0;

  const {
    groups: recommendedGroups,
    isLoading: recsLoading,
    isEmpty: recsEmpty,
  } = useRecommendedGroups(12);

  const featuredGroups = useMemo(
    () => groups.filter((g) => g.featured && !g.is_private).slice(0, 12),
    [groups],
  );

  const popularGroups = useMemo(
    () =>
      [...groups]
        .filter((g) => !g.is_private && !g.archived_at)
        .sort((a, b) => b.member_count - a.member_count)
        .slice(0, 6),
    [groups],
  );

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const runGroups = useMemo(
    () =>
      userGroups.filter((g) => g.user_role === 'admin' || g.user_role === 'moderator').sort(byName),
    [userGroups],
  );
  const memberGroups = useMemo(
    () =>
      userGroups.filter((g) => g.user_role !== 'admin' && g.user_role !== 'moderator').sort(byName),
    [userGroups],
  );
  const requestedGroups = useMemo(
    () => groups.filter((g) => g.has_pending_request && !g.is_member).sort(byName),
    [groups],
  );

  const railHandlers = {
    isAuthenticated: !!user,
    onJoin: joinGroup,
    onRequestJoin: (id: string) => requestJoin({ groupId: id }),
    onLeave: leaveGroup,
    isJoining,
    isRequesting,
    isLeaving,
  };

  return (
    <PageContainer flush className="relative flex flex-col gap-6 pb-8 pt-6 md:pb-12">
      <header className="grid gap-4">
        <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_min(30%,16rem)] sm:gap-6">
          <div>
            <h1 className="font-display text-4xl leading-tight tracking-tight sm:text-5xl">
              {t('pages.groups.title', 'Groups')}
            </h1>
            <p className="mt-2 max-w-reading text-pretty text-muted-foreground">
              {t(
                'pages.groups.opening.subtitle',
                'Find a queer group, show up to a meetup, or start something of your own.',
              )}
            </p>
            {/* Signed out, every group card carries its own "Sign in to join", so a
            header copy of it only repeated the cards. The empty state keeps one. */}
            {user && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <CreateGroupDialog
                  onCreateGroup={createGroup}
                  isCreating={isCreating}
                  open={createOpen}
                  onOpenChange={setCreateOpen}
                />
              </div>
            )}
          </div>
          <PublicPagePhoto slug="meet/groups" className="my-0 w-full sm:max-w-64" />
        </div>
        {activeTab === 'discover' && <GroupDiscoveryOpening />}
      </header>
      <GroupInvitationReview />

      {wantsMine && !user && (
        <EmptyState
          icon={LogIn}
          title={t('pages.groups.mine.signInTitle', 'Sign in to see your groups')}
          description={t(
            'pages.groups.mine.signInDescription',
            'Your groups, your admin roles and your open join requests are listed here once you sign in.',
          )}
          mood="neutral"
          primaryAction={{
            label: t('pages.groups.mine.signIn', 'Sign in'),
            onClick: () => navigate(signInHref),
          }}
        />
      )}

      <Tabs
        id="group-directory"
        tabIndex={-1}
        value={activeTab}
        onValueChange={setActiveTab}
        className="flex scroll-mt-28 flex-col gap-6"
      >
        <TabsList className={`grid w-full ${user ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <TabsTrigger value="discover" className="flex items-center gap-2">
            <Search size={16} aria-hidden /> {t('pages.groups.discover', 'Find groups')}
          </TabsTrigger>
          {user && (
            <TabsTrigger value="my-groups" className="flex items-center gap-2">
              <Users size={16} aria-hidden /> {t('pages.groups.myGroups', 'My Groups')}
              {userGroups.length > 0 && (
                <span className="tabular-nums text-muted-foreground">{userGroups.length}</span>
              )}
            </TabsTrigger>
          )}
          <TabsTrigger value="popular" className="flex items-center gap-2">
            <TrendingUp size={16} aria-hidden /> {t('pages.groups.popular', 'Popular')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="discover" className="flex flex-col gap-6">
          <GroupFilters
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            activeFilters={activeFilters}
            onFilterChange={setActiveFilters}
            selectedTags={selectedTags}
            onTagsChange={setSelectedTags}
          />

          {hasActiveFilters ? (
            isLoading ? (
              <div className={GRID}>
                {Array.from({ length: 6 }).map((_, i) => (
                  <GroupCard key={i} loading />
                ))}
              </div>
            ) : filteredGroups.length === 0 ? (
              <EmptyState
                icon={Search}
                title={t('pages.groups.noMatchTitle', 'No groups match your search')}
                description={t(
                  'pages.groups.noMatchDescription',
                  'Try a different keyword or clear your filters.',
                )}
                mood="neutral"
                primaryAction={{
                  label: t('pages.groups.clearFilters', 'Clear filters'),
                  onClick: () => {
                    setSearchQuery('');
                    setActiveFilters([]);
                    setSelectedTags([]);
                  },
                }}
              />
            ) : (
              <div className={GRID}>
                {filteredGroups.map((group) => (
                  <GroupCard
                    key={group.id}
                    group={group}
                    isAuthenticated={!!user}
                    onJoin={joinGroup}
                    onRequestJoin={(id) => requestJoin({ groupId: id })}
                    onLeave={leaveGroup}
                    isJoining={isJoining}
                    isRequesting={isRequesting}
                    isLeaving={isLeaving}
                  />
                ))}
              </div>
            )
          ) : isLoading ? (
            <div className={GRID}>
              {Array.from({ length: 6 }).map((_, i) => (
                <GroupCard key={i} loading />
              ))}
            </div>
          ) : groups.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t('pages.groups.emptyTitle', 'No groups here yet')}
              description={t(
                'pages.groups.emptyDescription',
                'Be the spark — create the first group and bring people together.',
              )}
              mood="encouraging"
              primaryAction={
                user
                  ? {
                      label: t('pages.groups.createGroup', 'Create a Group'),
                      onClick: () => setCreateOpen(true),
                    }
                  : {
                      label: t('common.signIn', 'Sign in'),
                      onClick: () => navigate(signInHref),
                    }
              }
            />
          ) : (
            <>
              {user && (
                <GroupDiscoveryRail
                  title={t('pages.groups.forYou', 'For you')}
                  icon={Sparkles}
                  groups={recommendedGroups}
                  loading={recsLoading}
                  {...railHandlers}
                  emptyState={
                    recsEmpty ? (
                      <EmptyState
                        icon={Sparkles}
                        title={t('pages.groups.forYouEmptyTitle', 'No suggestions yet')}
                        description={t(
                          'pages.groups.forYouEmptyDescription',
                          'Join a group or two and suggestions show up here.',
                        )}
                        mood="encouraging"
                      />
                    ) : undefined
                  }
                />
              )}

              {featuredGroups.length > 0 && (
                <GroupDiscoveryRail
                  title={t('pages.groups.featured', 'Featured')}
                  icon={Star}
                  groups={featuredGroups}
                  {...railHandlers}
                />
              )}

              <div className="flex flex-col gap-4">
                <h2 className="flex items-center gap-2 font-sans text-title font-bold">
                  <Users className="h-5 w-5 text-foreground" aria-hidden />
                  {t('pages.groups.allGroups', 'All groups')}
                </h2>
                <div className={GRID}>
                  {groups.map((group) => (
                    <GroupCard
                      key={group.id}
                      group={group}
                      isAuthenticated={!!user}
                      onJoin={joinGroup}
                      onRequestJoin={(id) => requestJoin({ groupId: id })}
                      onLeave={leaveGroup}
                      isJoining={isJoining}
                      isRequesting={isRequesting}
                      isLeaving={isLeaving}
                    />
                  ))}
                </div>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="my-groups" className="flex flex-col gap-6">
          {isLoadingUserGroups ? (
            <div className={GRID}>
              {Array.from({ length: 4 }).map((_, i) => (
                <GroupCard key={i} loading />
              ))}
            </div>
          ) : userGroups.length === 0 && requestedGroups.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t('pages.groups.mine.emptyTitle', 'You have not joined a group yet.')}
              description={t(
                'pages.groups.mine.emptyDescription',
                'Join a group to see its posts and meetups here, or start your own.',
              )}
              mood="encouraging"
              primaryAction={{
                label: t('pages.groups.discover', 'Find groups'),
                onClick: () => setActiveTab('discover'),
              }}
              secondaryAction={{
                label: t('pages.groups.createGroup', 'Create a Group'),
                onClick: () => setCreateOpen(true),
              }}
            />
          ) : (
            <>
              <MyGroupsSection
                title={t('pages.groups.mine.run', 'Groups you run')}
                icon={<Shield className="h-5 w-5" aria-hidden />}
                count={runGroups.length}
              >
                {runGroups.map((group) => (
                  <GroupCard
                    key={group.id}
                    group={group}
                    variant="mine"
                    onLeave={leaveGroup}
                    isLeaving={isLeaving}
                  />
                ))}
              </MyGroupsSection>
              <MyGroupsSection
                title={t('pages.groups.mine.member', 'Member of')}
                icon={<Users className="h-5 w-5" aria-hidden />}
                count={memberGroups.length}
              >
                {memberGroups.map((group) => (
                  <GroupCard
                    key={group.id}
                    group={group}
                    variant="mine"
                    onLeave={leaveGroup}
                    isLeaving={isLeaving}
                  />
                ))}
              </MyGroupsSection>
              <MyGroupsSection
                title={t('pages.groups.mine.requested', 'Waiting for approval')}
                icon={<Clock className="h-5 w-5" aria-hidden />}
                count={requestedGroups.length}
              >
                {requestedGroups.map((group) => (
                  <GroupCard key={group.id} group={group} />
                ))}
              </MyGroupsSection>
            </>
          )}
        </TabsContent>

        <TabsContent value="popular" className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp size={20} aria-hidden />
                {t('pages.groups.mostPopular', 'Most popular groups')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {popularGroups.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  {t('pages.groups.noPopular', 'No popular groups yet.')}
                </p>
              ) : (
                <div className={GRID}>
                  {popularGroups.map((group) => (
                    <GroupCard
                      key={group.id}
                      group={group}
                      isAuthenticated={!!user}
                      onJoin={joinGroup}
                      onRequestJoin={(id) => requestJoin({ groupId: id })}
                      onLeave={leaveGroup}
                      isJoining={isJoining}
                      isRequesting={isRequesting}
                      isLeaving={isLeaving}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}
