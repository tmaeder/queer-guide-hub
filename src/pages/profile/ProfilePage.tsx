import { PublicHankySignals } from '@/components/cultural/PublicHankySignals';
import { Suspense, useEffect, useState, useRef } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsTrigger } from '@/components/ui/tabs';
import {
  ArrowLeft,
  Flag,
  Lock,
  MoreHorizontal,
  QrCode,
  Settings,
  Share2,
  Shield,
  User,
} from '@/components/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SocialSummaryRow } from '@/components/profile/SocialSummaryRow';
import { ProfileQrDialog } from '@/components/profile/ProfileQrDialog';
import { ProfileHeader } from '@/components/profile/ProfileHeader';
import { ScrollableTabList } from '@/components/profile/ScrollableTabList';
import { UserRelationshipActions } from '@/components/profile/UserRelationshipActions';
import { OverviewTab } from '@/components/profile/tabs/OverviewTab';
import { ActivityTab } from '@/components/profile/tabs/ActivityTab';
import { PostsTab } from '@/components/profile/tabs/PostsTab';
import { TravelTab } from '@/components/profile/tabs/TravelTab';
import { DatingTab } from '@/components/profile/tabs/DatingTab';
import { useDatingLayerVisible } from '@/hooks/useIntimateProfile';
import { usePublicFootprint } from '@/hooks/useFootprintStats';
import { useUserGroups } from '@/hooks/useUserGroups';
import { useSocialSummary } from '@/hooks/useSocialSummary';
import { friendsDisplay, groupsDisplay } from '@/lib/profileSocialDisplay';
import { useUserReviews } from '@/hooks/useUserReviews';
import { useUserPostCount } from '@/hooks/useCommunityPosts';
import { ReportContentDialog } from '@/components/moderation/ReportContentDialog';
import { StatusPicker } from '@/components/status/StatusPicker';
import { ViewAsToggle } from '@/components/profile/ViewAsToggle';
import { previewFilterProfile, sectionVisible, type ProfileLens } from '@/lib/profileLens';
import { useSecurePublicProfile } from '@/hooks/useSecurePublicProfile';
import { useAuth } from '@/hooks/useAuth';
import { useUserRelationships } from '@/hooks/useUserRelationships';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { useStatus } from '@/hooks/useStatus';
import { usePublicStatus } from '@/hooks/usePublicStatus';
import { useToast } from '@/hooks/use-toast';
import { useMeta } from '@/hooks/useMeta';
import { useTranslation } from 'react-i18next';
import { publicDisplayName } from '@/lib/displayName';
import { useProfile } from '@/hooks/useProfile';
import { lazyRetry } from '@/utils/lazyRetry';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { profileEditPath, type ProfileEditorSection } from '@/lib/profileEditing';
import type { ProfileEditorHandle } from '@/components/profile/ProfileEditor';
import { PageContainer } from '@/components/layout/PageContainer';
import { AvatarDisplay } from '@/components/profile/AvatarDisplay';
import { USER_MODE_LABELS } from '@/lib/userMode';
import { recordProfileHit, useProfilePage } from '@/hooks/useProfilePage';
import { FeaturedEventsList, ProfileStatsCard } from '@/components/profile/ProfileLinkPageParts';

const ProfileEditor = lazyRetry(() => import('@/components/profile/ProfileEditor'));

const TABS = ['overview', 'posts', 'travel', 'activity', 'dating'] as const;
type ProfileTab = (typeof TABS)[number];
/** Old tab URLs → where that content lives now. */
const MOVED_TABS: Record<string, string> = {
  groups: 'activity',
  contributions: 'activity',
};
const MOVED_ELSEWHERE: Record<string, string> = {
  progress: '/hub/progress',
  account: '/settings/security',
  saved: '/hub/saved',
  trips: '/hub/plans',
};

/**
 * Unified profile page at /user/:userId/:tab? — identity only. Owners see the
 * same page with an audience lens and an inline avatar editor; every other
 * preference lives on /settings, progress on /hub/progress.
 */
export default function ProfilePage() {
  const { t, i18n } = useTranslation();
  const params = useParams<{ userId: string; tab?: string; locale?: string }>();
  const navigate = useLocalizedNavigate();
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();
  const { toast } = useToast();
  const targetUserId = params.userId;

  useMeta({ title: t('profile.page.metaTitle', { defaultValue: 'Profile' }), noIndex: true });

  const isOwnProfile = !!user && user.id === targetUserId;
  const {
    profile: secureProfile,
    loading: publicLoading,
    error: publicError,
  } = useSecurePublicProfile(isOwnProfile ? undefined : targetUserId);
  const { profile: ownProfile, loading: ownLoading, error: ownError } = useProfile();
  // The header and editors share the same self-read cache; public profiles keep
  // their server-filtered read. Background self-read failures must not discard drafts.
  const profile = isOwnProfile ? ownProfile : secureProfile;
  const loading = isOwnProfile ? ownLoading : publicLoading;
  const error = isOwnProfile ? (ownProfile ? null : ownError) : publicError;
  // The way back up: a friend's profile sits under Friends, anyone else's under
  // the member directory. Wait for the friends list so the level never swaps.
  const relationships = useUserRelationships();
  const relationship = targetUserId ? relationships.getRelationshipStatus(targetUserId) : null;
  const isFriend = relationship?.type === 'friend' && relationship.status === 'accepted';
  useBreadcrumbs(
    user && !isOwnProfile && profile && (relationships.hasLoaded || relationships.error)
      ? [
          isFriend
            ? { label: t('pages.friends.title', 'Friends'), href: '/hub/friends' }
            : { label: t('pages.members.title', 'Members'), href: '/meet/members' },
          {
            label: profile.username
              ? `@${profile.username}`
              : publicDisplayName(profile.display_name as string | undefined) ||
                t('profile.page.memberFallback', { defaultValue: 'Member' }),
          },
        ]
      : null,
  );
  const [searchParams] = useSearchParams();
  const editorRef = useRef<ProfileEditorHandle>(null);
  const { status: ownStatus } = useStatus();
  const { status: othersStatus } = usePublicStatus(isOwnProfile ? null : (targetUserId ?? null));
  const status = isOwnProfile ? ownStatus : othersStatus;
  const [statusPickerOpen, setStatusPickerOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [lens, setLens] = useState<ProfileLens>('you');

  const ownView = isOwnProfile && lens === 'you';
  const profilePage = useProfilePage(user ? targetUserId : undefined);
  const viewed =
    !!profile && !isOwnProfile && !(profile as unknown as Record<string, unknown>).locked;
  useEffect(() => {
    if (viewed && targetUserId) recordProfileHit(targetUserId, 'view');
  }, [viewed, targetUserId]);
  // The 18+ layer exists only between opted-in members, and never in the
  // owner's audience previews.
  const datingVisible = useDatingLayerVisible(targetUserId) && (!isOwnProfile || ownView);
  // A visitor sees Travel and Activity only when there is something in them.
  // Unknown (still loading) counts as visible, so the tab bar does not jump.
  const visitorId = isOwnProfile ? undefined : targetUserId;
  const footprint = usePublicFootprint(visitorId);
  const groups = useUserGroups(visitorId);
  // Friends and groups the member shows (as a list or a number) also fill the tab.
  const socialSummary = useSocialSummary(visitorId);
  const reviews = useUserReviews(visitorId);
  const posts = useUserPostCount(visitorId);
  const travelVisible = isOwnProfile || footprint.isLoading || footprint.shared;
  const postsVisible = isOwnProfile || posts.isLoading || (posts.data ?? 0) > 0;
  const activityVisible =
    isOwnProfile ||
    groups.isLoading ||
    reviews.isLoading ||
    socialSummary.isLoading ||
    groups.groups.length +
      (socialSummary.data?.groups ?? 0) +
      (socialSummary.data?.friends ?? 0) +
      (reviews.data?.length ?? 0) >
      0;
  const editSection = ownView && searchParams.get('edit') === 'avatar' ? 'avatar' : null;
  const tab: ProfileTab =
    (TABS as readonly string[]).includes(params.tab ?? '') &&
    (params.tab !== 'dating' || datingVisible) &&
    (params.tab !== 'posts' || postsVisible) &&
    (params.tab !== 'travel' || travelVisible) &&
    (params.tab !== 'activity' || activityVisible)
      ? (params.tab as ProfileTab)
      : 'overview';

  const basePath = `/user/${params.userId}`;
  const setTab = async (next: string) => {
    if (editorRef.current && !(await editorRef.current.savePending())) return;
    navigate(next === 'overview' ? basePath : `${basePath}/${next}`, { replace: true });
  };
  const openEditor = async (section: ProfileEditorSection, focusField?: string) => {
    if (!ownView || !targetUserId) return;
    if (editorRef.current && !(await editorRef.current.savePending())) return;
    navigate(profileEditPath(targetUserId, section, focusField));
  };
  const changeLens = async (next: ProfileLens) => {
    if (editorRef.current && !(await editorRef.current.savePending())) return;
    setLens(next);
  };
  const closeEditor = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('edit');
    next.delete('field');
    navigate(
      `${basePath}${tab === 'overview' ? '' : `/${tab}`}${next.size ? `?${next.toString()}` : ''}`,
      { replace: true },
    );
  };
  const editor = editSection ? (
    <Suspense fallback={<PageLoadingState variant="list" count={2} />}>
      <ProfileEditor
        section="avatar"
        openCurrentPhotoKey={location.key}
        onClose={closeEditor}
        editorRef={editorRef}
      />
    </Suspense>
  ) : undefined;

  // Retired tabs: same-page content moves to Activity, the rest to its new home.
  const prefix = params.locale ? `/${params.locale}` : '';
  if (params.tab && MOVED_TABS[params.tab])
    return <Navigate to={`${prefix}${basePath}/${MOVED_TABS[params.tab]}`} replace />;
  if (params.tab && MOVED_ELSEWHERE[params.tab] && isOwnProfile)
    return <Navigate to={`${prefix}${MOVED_ELSEWHERE[params.tab]}`} replace />;

  const handleShare = async () => {
    const url = window.location.href;
    const shareName = publicDisplayName(profile?.display_name as string | undefined);
    const title = shareName
      ? t('profile.page.shareTitle', { name: shareName, defaultValue: `${shareName}'s profile` })
      : t('profile.page.shareTitleAnon', { defaultValue: 'A queer.guide profile' });
    const text =
      profile?.bio ||
      (shareName
        ? t('profile.page.shareText', {
            name: shareName,
            defaultValue: `${shareName} on queer.guide`,
          })
        : t('profile.page.shareTextAnon', { defaultValue: 'A profile on queer.guide' }));
    if (navigator.share && navigator.canShare && navigator.canShare({ title, text, url })) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch {
        // fall back to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: t('profile.page.linkCopied', { defaultValue: 'Link copied' }),
        description: t('profile.page.linkCopiedBody', {
          defaultValue: 'Profile link copied to clipboard',
        }),
      });
    } catch {
      toast({
        title: t('profile.page.shareThis', { defaultValue: 'Share this profile' }),
        description: url,
        duration: 5000,
      });
    }
  };

  if (loading || authLoading) {
    return (
      <PageContainer>
        <div className="flex flex-col gap-6 animate-pulse">
          <div className="h-8 bg-muted rounded-element w-1/4" />
          <div className="h-64 bg-muted rounded-container" />
          <div className="h-32 bg-muted rounded-container" />
        </div>
      </PageContainer>
    );
  }

  // Profiles are members-only (get_public_profile_safe is not granted to anon),
  // so a signed-out visitor gets a sign-in prompt, never a false "not found".
  if (!user) {
    const redirect = encodeURIComponent(location.pathname + location.search + location.hash);
    return (
      <PageContainer size="form">
        <div className="flex flex-col items-center gap-6 py-12 text-center">
          <Lock size={32} className="text-muted-foreground" aria-hidden="true" />
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-headline">
              {t('profile.signInGate.title', 'Sign in to view this profile')}
            </h1>
            <p className="text-body-lg text-muted-foreground">
              {t(
                'profile.signInGate.body',
                'Member profiles are only visible to signed-in members.',
              )}
            </p>
          </div>
          <Button asChild>
            <LocalizedLink to={`/auth?redirect=${redirect}`} className="no-underline">
              {t('profile.signInGate.cta', 'Sign in')}
            </LocalizedLink>
          </Button>
        </div>
      </PageContainer>
    );
  }

  if (error || !profile) {
    return (
      <PageContainer>
        <div className="text-center py-12">
          <User size={48} style={{ margin: '0 auto 16px' }} className="text-muted-foreground" />
          <p className="text-base font-medium mb-2">
            {t('profile.page.notFound', { defaultValue: 'Profile not found' })}
          </p>
          <p className="text-muted-foreground mb-4">
            {t('profile.page.notFoundBody', {
              defaultValue: "This user profile doesn't exist or has been removed.",
            })}
          </p>
          <Button onClick={() => navigate('/meet/members')}>
            <ArrowLeft size={16} className="mr-2" />
            {t('profile.page.backToDirectory', { defaultValue: 'Back to directory' })}
          </Button>
        </div>
      </PageContainer>
    );
  }

  if ('locked' in profile && profile.locked && !isOwnProfile) {
    return (
      <PageContainer>
        {/* A locked profile is the basic card every signed-in member may see:
            name, avatar, mode and join date (get_public_profile_safe). */}
        <div className="flex flex-col items-center gap-4 py-12 text-center">
          <AvatarDisplay avatarUrl={profile.avatar_url ?? undefined} size="xl" />
          <div>
            <h1 className="text-headline">
              {publicDisplayName(profile.display_name as string | undefined) ||
                t('profile.page.memberFallback', { defaultValue: 'Member' })}
            </h1>
            {profile.username && (
              <p className="text-sm text-muted-foreground">@{profile.username}</p>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {[
              USER_MODE_LABELS[(profile as unknown as Record<string, unknown>).user_mode as string],
              profile.created_at &&
                t('profile.page.joined', {
                  date: new Date(profile.created_at).toLocaleDateString(i18n.language, {
                    month: 'long',
                    year: 'numeric',
                  }),
                  defaultValue: `Joined ${new Date(profile.created_at).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })}`,
                }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Lock size={14} aria-hidden />
            {(profile as unknown as Record<string, unknown>).profile_visibility === 'friends'
              ? t('profile.page.lockedFriends', {
                  defaultValue: 'The rest of this profile is visible to friends only.',
                })
              : t('profile.page.lockedPrivate', {
                  defaultValue: 'The rest of this profile is private.',
                })}
          </p>
          <UserRelationshipActions
            targetUserId={profile.user_id}
            targetName={profile.display_name}
          />
        </div>
      </PageContainer>
    );
  }

  const visibility =
    ((profile.privacy_settings as Record<string, unknown> | null)?.profile_visibility as
      string | boolean | undefined) ?? 'public';
  if ((visibility === 'private' || visibility === false) && !isOwnProfile) {
    return (
      <PageContainer>
        <div className="text-center py-12">
          <Shield size={48} style={{ margin: '0 auto 16px' }} className="text-muted-foreground" />
          <p className="text-base font-medium mb-2">
            {t('profile.page.private', { defaultValue: 'Private profile' })}
          </p>
          <p className="text-muted-foreground mb-4">
            {t('profile.page.privateBody', {
              defaultValue: 'This user has set their profile to private.',
            })}
          </p>
          <Button onClick={() => navigate('/meet/members')}>
            <ArrowLeft size={16} className="mr-2" />
            {t('profile.page.backToDirectory', { defaultValue: 'Back to directory' })}
          </Button>
        </div>
      </PageContainer>
    );
  }

  const privacySettings = (profile.privacy_settings ?? {}) as Record<string, unknown>;
  const socialVisible = sectionVisible(
    privacySettings.social_visibility as string | undefined,
    isOwnProfile ? lens : 'community',
    'community',
  );
  const lensVisible =
    ownView ||
    !isOwnProfile ||
    sectionVisible(
      typeof visibility === 'string' ? visibility : visibility ? 'public' : 'private',
      lens,
      'public',
    );

  return (
    <PageContainer>
      <div className="flex min-w-0 flex-col gap-6">
        {lensVisible ? (
          <>
            <ProfileHeader
              profile={
                isOwnProfile
                  ? previewFilterProfile(profile as unknown as Record<string, unknown>, lens)
                  : (profile as unknown as Record<string, unknown>)
              }
              isOwnProfile={ownView}
              status={status}
              onEditStatus={() => setStatusPickerOpen(true)}
              onEditAvatar={() => void openEditor('avatar')}
              previewing={isOwnProfile && !ownView}
              theme={profilePage.data?.theme}
              onLinkClick={
                isOwnProfile ? undefined : (url) => recordProfileHit(profile.user_id, 'link', url)
              }
              summary={
                socialVisible && (
                  <SocialSummaryRow
                    userId={profile.user_id}
                    isOwnProfile={ownView}
                    onPostsClick={postsVisible ? () => void setTab('posts') : undefined}
                    hideFriends={
                      isOwnProfile && !ownView && friendsDisplay(privacySettings) === 'hidden'
                    }
                    hideGroups={
                      isOwnProfile && !ownView && groupsDisplay(privacySettings) === 'hidden'
                    }
                  />
                )
              }
              tools={
                isOwnProfile ? (
                  <>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" className="px-2.5 sm:px-4">
                          <Share2 size={16} className="sm:mr-2" aria-hidden="true" />
                          <span className="sr-only sm:not-sr-only">
                            {t('profile.shareShort', 'Share')}
                          </span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => void handleShare()}>
                          <Share2 size={16} className="mr-2" aria-hidden="true" />
                          {t('profile.share', 'Share profile')}
                        </DropdownMenuItem>
                        {ownView && (
                          <DropdownMenuItem onSelect={() => setQrOpen(true)}>
                            <QrCode size={16} className="mr-2" aria-hidden="true" />
                            {t('profile.qr.open', 'Profile QR code')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {ownView && (
                      <Button variant="outline" size="icon" asChild>
                        <LocalizedLink to="/settings" aria-label={t('settings.title', 'Settings')}>
                          <Settings size={16} aria-hidden="true" />
                        </LocalizedLink>
                      </Button>
                    )}
                  </>
                ) : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('profile.moreActions', 'More actions')}
                      >
                        <MoreHorizontal size={18} aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => void handleShare()}>
                        <Share2 size={16} className="mr-2" aria-hidden="true" />
                        {t('profile.share', 'Share profile')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setReportOpen(true)}>
                        <Flag size={16} className="mr-2" aria-hidden="true" />
                        {t('profile.report', 'Report profile')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )
              }
            />

            {!ownView && targetUserId && <PublicHankySignals userId={targetUserId} />}
            <Tabs
              value={tab}
              onValueChange={(next) => void setTab(next)}
              className="w-full min-w-0"
            >
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-border">
                <ScrollableTabList
                  aria-label={t('profile.sections', 'Profile sections')}
                  className="w-auto gap-6 rounded-none bg-transparent p-0"
                >
                  {(
                    [
                      ['overview', t('profile.tabs.overview', 'Overview')],
                      ...(postsVisible
                        ? ([['posts', t('profile.tabs.posts', 'Posts')]] as const)
                        : []),
                      ...(travelVisible
                        ? ([['travel', t('profile.tabs.travel', 'Travel')]] as const)
                        : []),
                      ...(activityVisible
                        ? ([['activity', t('profile.tabs.activity', 'Activity')]] as const)
                        : []),
                      ...(datingVisible
                        ? ([['dating', t('profile.tabs.dating', 'Dating')]] as const)
                        : []),
                    ] as const
                  ).map(([v, l]) => (
                    <TabsTrigger
                      key={v}
                      value={v}
                      className="-mb-px h-11 shrink-0 snap-start whitespace-nowrap rounded-none border-b-2 border-transparent bg-transparent px-0 text-15 font-bold text-muted-foreground shadow-none active:scale-100 data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                    >
                      {l}
                    </TabsTrigger>
                  ))}
                </ScrollableTabList>
                {isOwnProfile && (
                  <ViewAsToggle
                    lens={lens}
                    onChange={(next) => void changeLens(next)}
                    className="mb-1.5"
                  />
                )}
              </div>

              <TabsContent value="overview" className="mt-6">
                <h2 className="sr-only">{t('profile.tabs.overview', 'Overview')}</h2>
                <OverviewTab
                  stats={ownView ? <ProfileStatsCard /> : undefined}
                  events={
                    ownView || !isOwnProfile ? (
                      <FeaturedEventsList ids={profilePage.data?.event_ids} />
                    ) : undefined
                  }
                  profile={profile as unknown as Record<string, unknown>}
                  isOwnProfile={isOwnProfile}
                  lens={lens}
                  onPostsClick={() => void setTab('posts')}
                  onEdit={(section, field) => void openEditor(section, field)}
                  editor={editor}
                />
              </TabsContent>

              <TabsContent value="posts" className="mt-6">
                <h2 className="sr-only">{t('profile.tabs.posts', 'Posts')}</h2>
                <PostsTab
                  userId={profile.user_id}
                  isOwnProfile={isOwnProfile}
                  lens={lens}
                  privacySettings={privacySettings}
                />
              </TabsContent>

              <TabsContent value="travel" className="mt-6">
                <h2 className="sr-only">{t('profile.tabs.travel', 'Travel')}</h2>
                <TravelTab
                  userId={profile.user_id}
                  isOwnProfile={ownView}
                  preferences={
                    ownView && (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" asChild>
                          <LocalizedLink to="/settings/travel">
                            {t('profile.travel.preferences', 'Travel preferences')}
                          </LocalizedLink>
                        </Button>
                        <Button variant="ghost" asChild>
                          <LocalizedLink
                            to={profileEditPath(profile.user_id, 'privacy', 'travel_visibility')}
                          >
                            {t('profile.travel.visibility', 'Travel visibility')}
                          </LocalizedLink>
                        </Button>
                      </div>
                    )
                  }
                />
              </TabsContent>

              {datingVisible && (
                <TabsContent value="dating" className="mt-6">
                  <h2 className="sr-only">{t('profile.tabs.dating', 'Dating')}</h2>
                  <DatingTab
                    userId={profile.user_id}
                    isOwnProfile={isOwnProfile}
                    displayName={
                      profile.username
                        ? `@${profile.username}`
                        : publicDisplayName(profile.display_name as string | undefined)
                    }
                  />
                </TabsContent>
              )}

              <TabsContent value="activity" className="mt-6">
                <h2 className="sr-only">{t('profile.tabs.activity', 'Activity')}</h2>
                <ActivityTab
                  userId={profile.user_id}
                  isOwnProfile={isOwnProfile}
                  lens={lens}
                  privacySettings={privacySettings}
                />
              </TabsContent>
            </Tabs>
          </>
        ) : (
          <>
            <ViewAsToggle
              lens={lens}
              onChange={(next) => void changeLens(next)}
              className="self-end"
            />
            <p className="rounded-container bg-card p-6 text-muted-foreground">
              {t(
                'profile.lensHidden',
                'This profile isn’t visible in this view. Switch to You to continue editing.',
              )}
            </p>
          </>
        )}
      </div>
      {ownView && <StatusPicker open={statusPickerOpen} onOpenChange={setStatusPickerOpen} />}
      {ownView && qrOpen && (
        <ProfileQrDialog
          userId={profile.user_id}
          username={profile.username}
          open={qrOpen}
          onOpenChange={setQrOpen}
        />
      )}
      {!isOwnProfile && user && (
        <ReportContentDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          contentType="profile"
          contentId={profile.user_id}
          targetUserId={profile.user_id}
        />
      )}
    </PageContainer>
  );
}
