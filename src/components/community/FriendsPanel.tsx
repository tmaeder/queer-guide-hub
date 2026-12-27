import type { ReactNode } from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useUserRelationships } from '@/hooks/useUserRelationships';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, Clock, Check, X, Siren, UserPlus } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { fetchProfilesByUserIds } from '@/hooks/usePageFetchers';
import { StartConversationButton } from '@/components/messaging/StartConversationButton';
import { useSOS } from '@/hooks/useSOS';
import { SOS_SETTINGS_PATH, useSosContacts, useSosFriendPrompt } from '@/hooks/useSosContacts';
import { SosContactToggle } from '@/components/safety/SosContactToggle';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { PeopleModeView } from '@/pages/people/PeopleModeView';
import { MeetMembersNotice } from '@/components/people/MeetMembersNotice';
import { OnlineFriendsStrip } from '@/components/community/OnlineFriendsStrip';
import { useOnlineFriends } from '@/hooks/useFriendIds';
import { useLocalizedLocations } from '@/hooks/useLocalizedLocations';

interface FriendProfile {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  location: string | null;
}

/**
 * One member per card. On a phone the actions sit below the name, because
 * beside it they push the card past the screen edge.
 */
function PersonRow({
  userId,
  profile,
  online = false,
  children,
  actions,
}: {
  userId: string;
  profile: FriendProfile | undefined;
  online?: boolean;
  /** Lines under the name. */
  children?: ReactNode;
  actions: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span className="relative inline-flex shrink-0">
            <Avatar style={{ width: 48, height: 48 }}>
              <AvatarImage
                src={profile?.avatar_url || undefined}
                alt={profile?.display_name || ''}
              />
              <AvatarFallback>
                {profile?.display_name?.charAt(0)?.toUpperCase() || 'U'}
              </AvatarFallback>
            </Avatar>
            {online && (
              <span
                aria-hidden
                className="border-2 absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-background bg-foreground"
              />
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate">
              <LocalizedLink to={`/user/${userId}`} className="font-medium no-underline">
                {profile?.display_name || t('common.unknown', 'Unknown')}
              </LocalizedLink>
            </p>
            {children}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      </CardContent>
    </Card>
  );
}

/**
 * Friends + pending-requests management (accept/reject/remove), SOS, and
 * start-conversation — the reusable body of the /hub/friends page,
 * also embedded in the /hub Contacts module. Assumes a signed-in user
 * (callers wrap in AuthGate). No page chrome — the container supplies it.
 */
export function FriendsPanel() {
  const navigate = useLocalizedNavigate();
  const { user } = useAuth();
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  // Friend-request notifications link to ?tab=requests.
  const initialTab = searchParams.get('tab') === 'requests' ? 'requests' : 'friends';
  const {
    acceptFriendRequest,
    rejectFriendRequest,
    removeRelationship,
    getFriends,
    getPendingRequests,
    getSentRequests,
    loading,
    hasLoaded,
    error,
    refetch,
  } = useUserRelationships();

  const onlineFriends = useOnlineFriends(user?.id);
  const onlineIds = new Set((onlineFriends ?? []).map((f) => f.user_id));
  const otherSide = (f: { user_id: string; target_user_id: string }) =>
    f.user_id === user?.id ? f.target_user_id : f.user_id;
  // Online friends first; otherwise the relationship order is kept.
  const friends = [...getFriends()].sort(
    (a, b) => Number(onlineIds.has(otherSide(b))) - Number(onlineIds.has(otherSide(a))),
  );
  const pendingRequests = getPendingRequests();
  const sentRequests = getSentRequests();

  const friendIds = user
    ? friends.map((f) => (f.user_id === user.id ? f.target_user_id : f.user_id))
    : [];
  const { audience, contactIds } = useSosContacts();
  const promptSosContact = useSosFriendPrompt();
  // Until the choice is known the button stays usable: the server picks the
  // recipients, so a failed load must not block an SOS.
  const sosRecipientIds =
    audience === 'chosen' ? friendIds.filter((id) => contactIds.includes(id)) : friendIds;
  const { sendSOS, canSend, loading: sosLoading, cooldownSeconds } = useSOS(sosRecipientIds);
  // The per-person switches are off while everyone is alerted, so say so here.
  const audienceLabel = !audience
    ? ''
    : `: ${
        audience === 'all'
          ? t('sos.contacts.audienceAll', {
              total: friendIds.length,
              defaultValue: 'All friends ({{total}})',
            })
          : t('sos.contacts.audienceChosen', {
              total: sosRecipientIds.length,
              defaultValue: 'Only chosen people ({{total}})',
            })
      }`;
  const nobodyChosen =
    audience === 'chosen' && friendIds.length > 0 && sosRecipientIds.length === 0;

  const profileIds = [
    ...new Set([
      ...friendIds,
      ...pendingRequests.map((request) => request.user_id),
      ...sentRequests.map((request) => request.target_user_id),
    ]),
  ].sort();
  const { data: profiles = [] } = useQuery({
    queryKey: ['friend-profiles', user?.id, profileIds],
    queryFn: () => fetchProfilesByUserIds<FriendProfile>(profileIds),
    enabled: !!user && profileIds.length > 0,
  });
  const profilesById = new Map(profiles.map((profile) => [profile.user_id, profile]));
  const formatLocation = useLocalizedLocations(profiles.map((profile) => profile.location));

  // Before the first fetch settles, and after a failed one, the lists are
  // empty for reasons that have nothing to do with the user's circle — so
  // neither state may render the "no friends yet" empty state.
  const status: 'loading' | 'error' | 'ready' = error ? 'error' : hasLoaded ? 'ready' : 'loading';

  const loadingState = (
    <div className="grid gap-4" aria-busy="true">
      <Skeleton height={80} />
      <Skeleton height={80} />
    </div>
  );
  const errorState = (
    <ErrorState
      title={t('pages.friends.loadError', 'Could not load your friends.')}
      onRetry={() => void refetch()}
    />
  );
  const requestCount = pendingRequests.length + sentRequests.length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {friendIds.length > 0 && (
          <Button asChild variant={nobodyChosen ? 'default' : 'soft'} size="sm">
            <LocalizedLink to={SOS_SETTINGS_PATH}>
              {nobodyChosen
                ? t('sos.contacts.choose', 'Choose contacts')
                : `${t('sos.contacts.title', 'SOS contacts')}${audienceLabel}`}
            </LocalizedLink>
          </Button>
        )}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="destructive"
              size="sm"
              disabled={!canSend || sosLoading}
              className="gap-1.5"
            >
              <Siren size={16} />
              {cooldownSeconds > 0
                ? `${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, '0')}`
                : t('sos.button')}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('sos.confirmTitle')}</AlertDialogTitle>
              <AlertDialogDescription>
                {audience === 'chosen'
                  ? t('sos.contacts.confirmChosen', {
                      names: sosRecipientIds
                        .map(
                          (id) =>
                            profilesById.get(id)?.display_name || t('common.unknown', 'Unknown'),
                        )
                        .join(', '),
                      defaultValue:
                        'This alerts {{names}} right away. Your location is shared if available.',
                    })
                  : t('sos.confirmBody', { count: friendIds.length })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <p className="text-sm">
              {t(
                'sos.notEmergency',
                'SOS does not call the police or an ambulance. In immediate danger, call the emergency number first.',
              )}{' '}
              <LocalizedLink to="/sos" className="underline">
                {t('sos.howItWorks', 'How SOS works')}
              </LocalizedLink>
            </p>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={sendSOS}
                className="bg-destructive text-destructive-foreground"
              >
                <Siren size={16} className="mr-1.5" />
                {sosLoading ? t('sos.sending') : t('sos.send')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <Tabs defaultValue={initialTab} style={{ width: '100%' }}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="friends" className="px-1 sm:px-4">
            <div className="flex items-center gap-2">
              <Users size={16} className="hidden sm:block" />
              {t('pages.friends.title', 'Friends')} ({friends.length})
            </div>
          </TabsTrigger>
          <TabsTrigger value="requests" className="px-1 sm:px-4">
            <div className="flex items-center gap-2">
              <Clock size={16} className="hidden sm:block" />
              {t('pages.friends.requests', 'Requests')} ({requestCount})
            </div>
          </TabsTrigger>
          <TabsTrigger value="discover" className="px-1 sm:px-4">
            <div className="flex items-center gap-2">
              <UserPlus size={16} className="hidden sm:block" />
              {t('people.friends.discover', 'Find people')}
            </div>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="friends">
          <div className="flex flex-col gap-4">
            {status === 'loading' ? (
              loadingState
            ) : status === 'error' ? (
              errorState
            ) : friends.length === 0 ? (
              <EmptyState
                icon={Users}
                title={t('pages.friends.empty.title', 'No friends yet.')}
                description={
                  sentRequests.length > 0
                    ? t('pages.friends.empty.pendingSent', {
                        count: sentRequests.length,
                        defaultValue:
                          'You have {{count}} sent requests waiting for an answer. See the Requests tab.',
                      })
                    : t('pages.friends.empty.description', 'Find people to connect with.')
                }
                mood="encouraging"
                primaryAction={{
                  label: t('pages.friends.empty.cta', 'Find people'),
                  onClick: () => navigate('/meet/members'),
                }}
              />
            ) : (
              <>
                <section className="flex flex-col gap-2">
                  <h2 className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('people.onlineFriends.title', 'Online now')}
                  </h2>
                  <OnlineFriendsStrip friends={onlineFriends} variant="list" showEmpty />
                </section>
                <div className="grid grid-cols-1 gap-4">
                  {friends.map((friendship) => {
                    const friendId =
                      friendship.user_id === user!.id
                        ? friendship.target_user_id
                        : friendship.user_id;
                    const profile = profilesById.get(friendId);
                    const isOnline = onlineIds.has(friendId);
                    return (
                      <PersonRow
                        key={friendship.id}
                        userId={friendId}
                        profile={profile}
                        online={isOnline}
                        actions={
                          <>
                            <StartConversationButton
                              userId={friendId}
                              userName={profile?.display_name || undefined}
                              variant="soft"
                              size="sm"
                            />
                            <SosContactToggle userId={friendId} name={profile?.display_name} />
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="soft" size="sm" disabled={loading}>
                                  {t('common.remove', 'Remove')}
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>
                                    {t('pages.friends.removeConfirmTitle', {
                                      name: profile?.display_name || t('common.unknown', 'Unknown'),
                                      defaultValue: 'Remove {{name}} from your friends?',
                                    })}
                                  </AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {t(
                                      'pages.friends.removeConfirmBody',
                                      'They lose access to your friends-only profile details. They are not notified.',
                                    )}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>
                                    {t('common.cancel', 'Cancel')}
                                  </AlertDialogCancel>
                                  <AlertDialogAction onClick={() => removeRelationship(friendId)}>
                                    {t('common.remove', 'Remove')}
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </>
                        }
                      >
                        {isOnline && (
                          <p className="text-2xs text-muted-foreground">
                            {t('people.onlineFriends.online', 'Online')}
                          </p>
                        )}
                        {profile?.location && (
                          <p className="text-sm text-muted-foreground">
                            {formatLocation(profile.location)}
                          </p>
                        )}
                      </PersonRow>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </TabsContent>

        <TabsContent value="requests">
          <div className="flex flex-col gap-4">
            {status === 'loading' ? (
              loadingState
            ) : status === 'error' ? (
              errorState
            ) : requestCount === 0 ? (
              <EmptyState
                icon={Clock}
                title={t('pages.friends.requestsEmpty', 'No open friend requests.')}
                description={t('pages.friends.empty.description', 'Find people to connect with.')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {pendingRequests.length > 0 && sentRequests.length > 0 && (
                  <h3 className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
                    {t('pages.friends.received', 'Received')}
                  </h3>
                )}
                {pendingRequests.map((request) => {
                  const profile = profilesById.get(request.user_id);
                  return (
                    <PersonRow
                      key={request.id}
                      userId={request.user_id}
                      profile={profile}
                      actions={
                        <>
                          <Button
                            variant="default"
                            size="sm"
                            onClick={async () => {
                              const { error: failed } = await acceptFriendRequest(request.id);
                              if (!failed) promptSosContact(request.user_id, 'accepted');
                            }}
                            disabled={loading}
                          >
                            <div className="flex items-center gap-2">
                              <Check size={16} />
                              {t('common.accept', 'Accept')}
                            </div>
                          </Button>
                          <Button
                            variant="soft"
                            size="sm"
                            onClick={() => rejectFriendRequest(request.id)}
                            disabled={loading}
                          >
                            <div className="flex items-center gap-2">
                              <X size={16} />
                              {t('common.decline', 'Decline')}
                            </div>
                          </Button>
                        </>
                      }
                    >
                      <p className="text-sm text-muted-foreground">
                        {t('pages.friends.sentRequest', 'Sent you a friend request')}
                      </p>
                      {profile?.location && (
                        <p className="text-sm text-muted-foreground">
                          {formatLocation(profile.location)}
                        </p>
                      )}
                    </PersonRow>
                  );
                })}
                {sentRequests.length > 0 && (
                  <h3 className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
                    {t('pages.friends.sent', 'Sent')}
                  </h3>
                )}
                {sentRequests.map((request) => {
                  const profile = profilesById.get(request.target_user_id);
                  return (
                    <PersonRow
                      key={request.id}
                      userId={request.target_user_id}
                      profile={profile}
                      actions={
                        <>
                          <Badge variant="secondary">
                            {t('pages.friends.pendingBadge', 'Pending')}
                          </Badge>
                          {audience === 'chosen' && (
                            <SosContactToggle
                              userId={request.target_user_id}
                              name={profile?.display_name}
                            />
                          )}
                          <Button
                            variant="soft"
                            size="sm"
                            onClick={() => removeRelationship(request.target_user_id)}
                            disabled={loading}
                          >
                            {t('pages.friends.cancelRequest', 'Withdraw')}
                          </Button>
                        </>
                      }
                    >
                      <p className="text-sm text-muted-foreground">
                        {t('pages.friends.waitingForAnswer', 'Waiting for an answer')}
                      </p>
                    </PersonRow>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="discover">
          <PeopleModeView mode="friends" emptyState={<MeetMembersNotice />} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
