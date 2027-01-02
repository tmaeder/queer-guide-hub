import { useEffect, useState } from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Image } from '@/components/ui/Image';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Users,
  Lock,
  Globe,
  ArrowLeft,
  UserPlus,
  UserMinus,
  Settings,
  Calendar,
  MessageSquare,
  Folder,
} from '@/components/icons';
import { useQueryClient } from '@tanstack/react-query';
import { useGroups } from '@/hooks/useGroups';
import { useGroupPosts } from '@/hooks/useGroupPosts';
import { useGroupEvents, usePublicGroupMeetup } from '@/hooks/useGroupEvents';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { GroupPostCard } from '@/components/groups/GroupPostCard';
import { GroupPostDialog } from '@/components/groups/GroupPostDialog';
import { GroupMembersList } from '@/components/groups/GroupMembersList';
import { AddMemberDialog } from '@/components/groups/AddMemberDialog';
import { CallButton } from '@/components/calls/CallButton';
import { InviteFriendsDialog } from '@/components/groups/InviteFriendsDialog';
import { CreateGroupEventDialog } from '@/components/groups/CreateGroupEventDialog';
import { GroupEventCard } from '@/components/groups/GroupEventCard';
import { GroupNextMeetup } from '@/components/groups/GroupNextMeetup';
import { GroupAboutPanel } from '@/components/groups/GroupAboutPanel';
import { groupOrganisers } from '@/components/groups/groupOrganisers';
import { useGroupCollections } from '@/hooks/useGroupCollections';
import { useTranslation } from 'react-i18next';
import { Editable } from '@/components/admin/inline/Editable';
import { GroupCollections } from '@/components/groups/GroupCollections';
import { PageContainer } from '@/components/layout/PageContainer';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { MeetNavBar } from '@/components/meet/MeetNav';

export default function GroupDetail() {
  const { groupId } = useParams<{ groupId: string }>();
  const { pathname } = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const {
    groups,
    userGroups,
    isLoading,
    joinGroup,
    isJoining,
    requestJoin,
    isRequesting,
    leaveGroup,
    isLeaving,
  } = useGroups();
  const listedGroup = groups.find((item) => item.id === groupId);
  const membership = userGroups.find((item) => item.id === groupId);
  const group = listedGroup ?? membership;
  const listedRole = listedGroup && 'user_role' in listedGroup ? listedGroup.user_role : undefined;
  const role = typeof listedRole === 'string' ? listedRole : membership?.user_role;
  const pending = listedGroup?.has_pending_request;
  const canViewGroup = !!group && (!!user || (!group.is_private && !group.archived_at));
  const canViewEvents = !!user && !!group && (!group.is_private || !!group.is_member);
  const publicMeetup = usePublicGroupMeetup(groupId, !authLoading && !user && canViewGroup);
  const signInPath = `/auth?redirect=${encodeURIComponent(pathname)}`;

  const {
    posts,
    groupMembers,
    isLoading: postsLoading,
    createPost,
    isCreatingPost,
    likePost,
    unlikePost,
    voteOnPoll,
    togglePin,
  } = useGroupPosts(user && group ? group.id : '');

  const {
    events,
    isLoading: eventsLoading,
    isError: eventsError,
    refetch: refetchEvents,
    createEvent,
    isCreatingEvent,
    joinEvent,
    isJoiningEvent,
    leaveEvent,
    isLeavingEvent,
    deleteEvent,
    isDeletingEvent,
  } = useGroupEvents(canViewEvents ? group.id : '');

  // Counted here so an empty optional tab can stay hidden; react-query shares
  // the request with GroupCollections.
  const { data: collections = [] } = useGroupCollections(user && group ? group.id : '');

  // Notifications link here with ?post=<id>: open Posts and scroll to that post.
  const [searchParams] = useSearchParams();
  const linkedPostId = searchParams.get('post');
  // null until the visitor picks a tab: members then land on activity (Posts),
  // everyone else on Members. Membership loads async, so it is derived below.
  const [activeTab, setActiveTab] = useState<string | null>(linkedPostId ? 'posts' : null);
  const [openedAt] = useState(Date.now);
  const linkedPostLoaded = !!linkedPostId && posts.some((post) => post.id === linkedPostId);
  useEffect(() => {
    if (!linkedPostLoaded) return;
    document
      .getElementById(`group-post-${linkedPostId}`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [linkedPostLoaded, linkedPostId]);

  function openSection(tab: string, target = 'group-detail-sections') {
    setActiveTab(tab);
    requestAnimationFrame(() => {
      const section = document.getElementById(target);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: 'start' });
    });
  }

  function refreshGroup() {
    void queryClient.invalidateQueries({ queryKey: ['groups'] });
    void queryClient.invalidateQueries({ queryKey: ['user-groups'] });
  }

  if (authLoading || isLoading) {
    return (
      <>
        <MeetNavBar />
        <PageContainer>
          <div className="animate-pulse flex flex-col gap-6">
            <div className="h-8 bg-muted rounded-element w-1/3" />
            <div className="h-32 bg-muted rounded-element" />
            <div className="h-64 bg-muted rounded-element" />
          </div>
        </PageContainer>
      </>
    );
  }

  if (!user && !canViewGroup) {
    return (
      <>
        <MeetNavBar />
        <PageContainer className="grid gap-4">
          <Alert>
            <AlertDescription>
              {t('pages.groupDetail.signInRequired', 'Please sign in to view group details.')}
            </AlertDescription>
          </Alert>
          <div>
            <Button asChild>
              <LocalizedLink to={signInPath}>{t('common.signIn', 'Sign in')}</LocalizedLink>
            </Button>
          </div>
        </PageContainer>
      </>
    );
  }

  if (!group) {
    return (
      <>
        <MeetNavBar />
        <PageContainer>
          <div className="text-center flex flex-col gap-4">
            <h1 className="text-2xl font-bold">{t('groups.page.notFound', 'Group not found')}</h1>
            <p className="text-muted-foreground">
              {t(
                'groups.page.notFoundText',
                'This group does not exist, or you do not have access to it.',
              )}
            </p>
            <Button asChild>
              <LocalizedLink to="/meet/groups">
                <ArrowLeft size={16} className="mr-2" />
                {t('pages.groupDetail.opening.allGroups', 'All groups')}
              </LocalizedLink>
            </Button>
          </div>
        </PageContainer>
      </>
    );
  }

  const canManage = role === 'admin' || role === 'moderator';
  const meetup = canViewEvents
    ? events.find(
        (event) =>
          Date.parse(event.start_date) >= openedAt &&
          !['dead', 'cancelled', 'dead_link'].includes(event.liveness_status),
      )
    : !user
      ? publicMeetup.data
      : undefined;

  return (
    <>
      <MeetNavBar />
      <PageContainer flush className="flex min-w-0 flex-col gap-6 pb-8 pt-4 md:pb-12">
        <header className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
          <div className="grid min-w-0 gap-4">
            <LocalizedLink
              to="/meet/groups"
              className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-semibold text-muted-foreground underline-offset-4 hover:underline"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {t('pages.groupDetail.opening.allGroups', 'All groups')}
            </LocalizedLink>
            <div className="flex min-w-0 items-start gap-4">
              <div className="w-16 shrink-0 sm:w-20">
                <Image
                  src={group.image_url}
                  alt=""
                  aspect="square"
                  imageRole="thumb"
                  rounded="element"
                  fallbackEntityType="default"
                  fallbackKey={group.id}
                  fallbackGlyph="community"
                />
              </div>
              <div className="min-w-0">
                <h1 className="break-words font-display text-headline leading-tight tracking-tight md:text-display">
                  <Editable
                    contentType="community_groups"
                    recordId={group.id}
                    field="name"
                    value={group.name}
                    onSaved={refreshGroup}
                  >
                    {group.name}
                  </Editable>
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    {group.is_private ? (
                      <Lock size={14} aria-hidden="true" />
                    ) : (
                      <Globe size={14} aria-hidden="true" />
                    )}
                    {group.is_private
                      ? t('pages.groupDetail.opening.privateGroup', 'Private group')
                      : t('pages.groupDetail.opening.publicGroup', 'Public group')}
                  </span>
                  <span>
                    {t('pages.groups.opening.memberCount', {
                      count: group.member_count,
                      defaultValue_one: '{{count}} member',
                      defaultValue_other: '{{count}} members',
                    })}
                  </span>
                  {group.city && <span>{group.city}</span>}
                  {role && (
                    <Badge variant="secondary">
                      {t(`groups.role.${role}`, { defaultValue: role })}
                    </Badge>
                  )}
                  <span>
                    {t('pages.groupDetail.opening.created', 'Created {{date}}', {
                      date: new Date(group.created_at).toLocaleDateString(i18n?.language),
                    })}
                  </span>
                </div>
                {group.tags && group.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {group.tags.map((tag) => (
                      <LocalizedLink
                        key={tag}
                        to={`/tags/${encodeURIComponent(tag)}`}
                        className={badgeVariants({ variant: 'outline' })}
                      >
                        {tag}
                      </LocalizedLink>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <Editable
              contentType="community_groups"
              recordId={group.id}
              field="description"
              value={group.description}
              onSaved={refreshGroup}
              fieldOverride={{ type: 'textarea' }}
              as="div"
            >
              <p className="max-w-reading whitespace-pre-line break-words text-pretty text-muted-foreground">
                {group.description?.trim() ||
                  t(
                    'pages.groupDetail.opening.noDescription',
                    'This group hasn’t added a description yet.',
                  )}
              </p>
            </Editable>

            <GroupAboutPanel
              isMember={Boolean(group.is_member)}
              canManage={canManage}
              isPrivate={group.is_private}
              rules={group.rules}
              lastActivityAt={group.last_activity_at}
              createdAt={group.created_at}
              // Members are only loaded for signed-in visitors, and RLS hides a
              // private group's list from non-organisers, so "none listed" is
              // only claimed when we could actually read the list.
              organisers={
                user && (!group.is_private || group.is_member)
                  ? groupOrganisers(groupMembers)
                  : null
              }
            />

            <div className="flex flex-wrap items-center gap-2">
              {!user ? (
                <Button asChild>
                  <LocalizedLink to={signInPath}>
                    {t('pages.groups.opening.signIn', 'Sign in to join')}
                  </LocalizedLink>
                </Button>
              ) : group.is_member ? (
                <>
                  {group.chat_conversation_id ? (
                    <Button asChild>
                      <LocalizedLink
                        to={`/messages?filter=groups&conversation=${group.chat_conversation_id}`}
                      >
                        <MessageSquare size={16} aria-hidden="true" />
                        {t('pages.groupDetail.opening.chat', 'Open group chat')}
                      </LocalizedLink>
                    </Button>
                  ) : (
                    <Button onClick={() => openSection('posts')}>
                      <MessageSquare size={16} aria-hidden="true" />
                      {t('pages.groupDetail.opening.discussion', 'See group discussions')}
                    </Button>
                  )}
                  <CallButton contextType="group" contextId={group.id} />
                  <InviteFriendsDialog groupId={group.id} />
                  {canManage && (
                    <Button variant="soft" onClick={() => openSection('members')}>
                      <Settings size={16} aria-hidden="true" />
                      {t('pages.groupDetail.opening.manage', 'Manage group')}
                    </Button>
                  )}
                  <Button onClick={() => leaveGroup(group.id)} disabled={isLeaving} variant="soft">
                    <UserMinus size={16} aria-hidden="true" />
                    {isLeaving
                      ? t('pages.groupDetail.opening.leaving', 'Leaving…')
                      : t('pages.groupDetail.opening.leave', 'Leave group')}
                  </Button>
                </>
              ) : group.is_private ? (
                <Button
                  disabled={isRequesting || pending}
                  onClick={() => requestJoin({ groupId: group.id })}
                >
                  <Lock size={16} aria-hidden="true" />
                  {pending
                    ? t('pages.groupDetail.opening.requested', 'Request pending')
                    : isRequesting
                      ? t('pages.groupDetail.opening.requesting', 'Sending request…')
                      : t('pages.groupDetail.opening.request', 'Request to join')}
                </Button>
              ) : (
                <Button onClick={() => joinGroup(group.id)} disabled={isJoining}>
                  <UserPlus size={16} aria-hidden="true" />
                  {isJoining
                    ? t('pages.groupDetail.opening.joining', 'Joining…')
                    : t('pages.groupDetail.opening.join', 'Join group')}
                </Button>
              )}
              <AdminEditButton
                contentType="community_groups"
                contentId={group.id}
                contentName={group.name}
                currentData={group as unknown as Record<string, unknown>}
                size="default"
                exportable
              />
            </div>
          </div>

          {/* An empty "Next meetup" box used to lead the page. It shows only when
              there is a meetup (or one is loading or failed to load). */}
          {(meetup ||
            (user
              ? eventsLoading || eventsError
              : publicMeetup.isLoading || publicMeetup.isError)) && (
            <div className="lg:mt-12">
              <GroupNextMeetup
                meetup={meetup}
                loading={user ? eventsLoading : publicMeetup.isLoading}
                error={user ? eventsError : publicMeetup.isError}
                onRetry={() => void (user ? refetchEvents() : publicMeetup.refetch())}
                emptyMessage={
                  group.is_private && !group.is_member
                    ? t(
                        'pages.groupDetail.opening.memberMeetups',
                        'Meetups are visible to group members.',
                      )
                    : user
                      ? t(
                          'pages.groupDetail.opening.noMeetups',
                          'No upcoming meetups are listed yet.',
                        )
                      : t(
                          'pages.groupDetail.opening.noPublicMeetups',
                          'No upcoming public meetups are listed yet.',
                        )
                }
                eventPath={
                  !user && publicMeetup.data
                    ? `/events/${publicMeetup.data.slug || publicMeetup.data.id}`
                    : undefined
                }
                onViewEvents={
                  meetup && user
                    ? () => openSection('events', `group-event-${meetup.id}`)
                    : group.is_member
                      ? () => openSection('events')
                      : undefined
                }
              />
            </div>
          )}
        </header>

        {user && (
          <Tabs
            id="group-detail-sections"
            tabIndex={-1}
            value={activeTab ?? (group.is_member ? 'posts' : 'members')}
            onValueChange={setActiveTab}
            className="min-w-0 scroll-mt-28"
          >
            <TabsList
              aria-label={t('pages.groupDetail.sections', 'Group sections')}
              className="w-full"
            >
              <TabsTrigger value="members" className="gap-2">
                <Users size={16} aria-hidden="true" />
                {t('pages.groupDetail.members', 'Members')}
                <span className="tabular-nums text-muted-foreground">{group.member_count}</span>
              </TabsTrigger>
              {/* Posts are readable by members only (group_posts RLS), so a
                  non-member would only ever see an empty tab. */}
              {group.is_member && (
                <TabsTrigger value="posts" className="gap-2">
                  <MessageSquare size={16} aria-hidden="true" />
                  {t('pages.groupDetail.posts', 'Posts')}
                  {!postsLoading && (
                    <span className="tabular-nums text-muted-foreground">{posts.length}</span>
                  )}
                </TabsTrigger>
              )}
              {(group.is_member || events.length > 0) && (
                <TabsTrigger value="events" className="gap-2">
                  <Calendar size={16} aria-hidden="true" />
                  {t('pages.groupDetail.events', 'Events')}
                  {!eventsLoading && (
                    <span className="tabular-nums text-muted-foreground">{events.length}</span>
                  )}
                </TabsTrigger>
              )}
              {(group.is_member || collections.length > 0) && (
                <TabsTrigger value="collections" className="gap-2">
                  <Folder size={16} aria-hidden="true" />
                  {t('pages.groupDetail.collections', 'Collections')}
                  <span className="tabular-nums text-muted-foreground">{collections.length}</span>
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent
              value="members"
              style={{ flexDirection: 'column', gap: '24px' }}
              className="flex"
            >
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>
                      {t('pages.groupDetail.members', 'Members')} ({group.member_count})
                    </CardTitle>
                    {canManage && groupId && (
                      <AddMemberDialog
                        groupId={groupId}
                        existingMemberIds={groupMembers.map((m) => m.user_id)}
                        onMemberAdded={() =>
                          queryClient.invalidateQueries({ queryKey: ['group-members', groupId] })
                        }
                      />
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  {groupMembers.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">
                      {t('groups.page.noMembers', 'No members yet.')}
                    </p>
                  ) : (
                    <GroupMembersList
                      members={groupMembers}
                      canManage={canManage}
                      groupId={groupId}
                      onStartConversation={(_userId) => {
                        toast({
                          title: t('groups.page.notAvailable', 'Not yet available'),
                          description: t(
                            'groups.page.noDirectMessages',
                            'Direct messaging is not yet available.',
                          ),
                        });
                      }}
                      onMembersChanged={() =>
                        queryClient.invalidateQueries({ queryKey: ['group-members', groupId] })
                      }
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent
              value="posts"
              style={{ flexDirection: 'column', gap: '24px' }}
              className="flex"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-semibold">
                    {t('pages.groupDetail.postsTitle', 'Group posts')}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {group.chat_conversation_id
                      ? t(
                          'pages.groupDetail.postsVsChat',
                          'Posts stay on this page for members. Quick conversation happens in the group chat in Messages.',
                        )
                      : t('pages.groupDetail.postsOnly', 'Posts stay on this page for members.')}
                  </p>
                </div>
                {group.is_member && (
                  <GroupPostDialog
                    onCreatePost={createPost}
                    isCreating={isCreatingPost}
                    groupMembers={groupMembers}
                    canCreateAnnouncement={canManage}
                    canPin={canManage}
                  />
                )}
              </div>

              {postsLoading ? (
                <div className="flex flex-col gap-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="animate-pulse">
                      <div className="h-32 bg-muted rounded-element" />
                    </div>
                  ))}
                </div>
              ) : posts.length === 0 ? (
                <Card>
                  <CardContent style={{ padding: '32px' }} className="text-center">
                    <MessageSquare
                      size={48}
                      style={{ margin: '0 auto 16px' }}
                      className="text-muted-foreground"
                    />
                    <h3 className="text-lg font-semibold mb-2">
                      {t('groups.page.noPosts', 'No posts yet')}
                    </h3>
                    <p className="text-muted-foreground mb-4">
                      {group.is_member
                        ? t('groups.page.firstPost', 'Write the first post in this group.')
                        : t(
                            'groups.page.joinForPosts',
                            'Join the group to see and participate in discussions.',
                          )}
                    </p>
                    {group.is_member && (
                      <GroupPostDialog
                        onCreatePost={createPost}
                        isCreating={isCreatingPost}
                        groupMembers={groupMembers}
                        canCreateAnnouncement={canManage}
                        canPin={canManage}
                      />
                    )}
                  </CardContent>
                </Card>
              ) : (
                <div className="flex flex-col gap-4">
                  {posts.map((post) => (
                    <div key={post.id} id={`group-post-${post.id}`} className="scroll-mt-24">
                      <GroupPostCard
                        post={post}
                        onLike={likePost}
                        onUnlike={unlikePost}
                        onVote={voteOnPoll}
                        onTogglePin={canManage ? togglePin : undefined}
                        canManage={canManage}
                      />
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent
              value="events"
              style={{ flexDirection: 'column', gap: '24px' }}
              className="flex"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">{t('groups.page.events', 'Group events')}</h3>
                {group.is_member && (
                  <CreateGroupEventDialog
                    onCreateEvent={createEvent}
                    isCreating={isCreatingEvent}
                  />
                )}
              </div>

              {eventsLoading ? (
                <div className="flex flex-col gap-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="animate-pulse">
                      <div className="h-48 bg-muted rounded-element" />
                    </div>
                  ))}
                </div>
              ) : events.length === 0 ? (
                <Card>
                  <CardContent style={{ padding: '32px' }} className="text-center">
                    <Calendar
                      size={48}
                      style={{ margin: '0 auto 16px' }}
                      className="text-muted-foreground"
                    />
                    <h3 className="text-lg font-semibold mb-2">
                      {t('groups.page.noEvents', 'No events yet')}
                    </h3>
                    <p className="text-muted-foreground mb-4">
                      {group.is_member
                        ? t('groups.page.firstEvent', 'Create the first event for this group.')
                        : t(
                            'groups.page.joinForEvents',
                            'Join the group to see and participate in events.',
                          )}
                    </p>
                    {group.is_member && (
                      <CreateGroupEventDialog
                        onCreateEvent={createEvent}
                        isCreating={isCreatingEvent}
                      />
                    )}
                  </CardContent>
                </Card>
              ) : (
                <div className="flex flex-col gap-4">
                  {events.map((event) => (
                    <div
                      key={event.id}
                      id={`group-event-${event.id}`}
                      tabIndex={-1}
                      className="scroll-mt-28"
                    >
                      <GroupEventCard
                        event={event}
                        onJoinEvent={joinEvent}
                        onLeaveEvent={leaveEvent}
                        onDeleteEvent={canManage ? deleteEvent : undefined}
                        isJoining={isJoiningEvent}
                        isLeaving={isLeavingEvent}
                        isDeleting={isDeletingEvent}
                        canManage={canManage}
                      />
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent
              value="collections"
              style={{ flexDirection: 'column', gap: '24px' }}
              className="flex"
            >
              <GroupCollections groupId={groupId!} isMember={Boolean(group.is_member)} />
            </TabsContent>
          </Tabs>
        )}
      </PageContainer>
    </>
  );
}
