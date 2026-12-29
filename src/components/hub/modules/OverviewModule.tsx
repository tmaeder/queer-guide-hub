import { useMemo } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { ArrowRight, CalendarClock, Check, Heart, Luggage, Users, X } from '@/components/icons';
import type { LucideIcon } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { AgendaRow } from '@/components/hub/AgendaRow';
import { useAuth } from '@/hooks/useAuth';
import { useMyAgenda } from '@/hooks/useMyAgenda';
import { useUserRelationships } from '@/hooks/useUserRelationships';
import { useSosAsk } from '@/components/safety/useSosAsk';
import { fetchProfilesByUserIds } from '@/hooks/usePageFetchers';
import { useMyIntimateProfile } from '@/hooks/useIntimateProfile';
import { useIntimateMatches } from '@/hooks/useIntimateMatches';
import { useTrips, type TripListItem } from '@/hooks/useTrips';
import { getTripPhase, phaseStatusText } from '@/components/trips/tripPhase';
import { resolveTripTitle } from '@/components/trips/tripTitle';
import { useOnlineFriends } from '@/hooks/useFriendIds';
import { OnlineFriendsStrip } from '@/components/community/OnlineFriendsStrip';
import { SimilarMembersRail } from '@/components/people/SimilarMembersRail';

interface ProfileRow {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  location: string | null;
}

/** The trip in progress, else the dated trip that starts soonest. */
function pickNextTrip(trips: TripListItem[] | undefined, now = new Date()): TripListItem | null {
  const upcoming = (trips ?? [])
    .map((trip) => ({ trip, phase: getTripPhase(trip, now) }))
    .filter(({ phase }) => phase === 'live' || phase === 'countdown' || phase === 'plan');
  const live = upcoming.find(({ phase }) => phase === 'live');
  if (live) return live.trip;
  upcoming.sort((a, b) => (a.trip.start_date ?? '').localeCompare(b.trip.start_date ?? ''));
  return upcoming[0]?.trip ?? null;
}

/** Section wrapper: heading + "see all" link into the owning surface. */
function OverviewSection({
  icon: Icon,
  title,
  to,
  seeAllLabel,
  children,
}: {
  icon: LucideIcon;
  title: string;
  to: string;
  seeAllLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-title font-bold">
          <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
          {title}
        </h2>
        <LocalizedLink
          to={to}
          className="flex items-center gap-1 text-13 text-muted-foreground no-underline hover:text-foreground"
        >
          {seeAllLabel}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </LocalizedLink>
      </div>
      {children}
    </section>
  );
}

/**
 * Hub Overview — actionable-only landing (2026-07 declutter). Renders a
 * section ONLY when something needs the user: pending friend requests
 * (inline accept/decline), the next 48h of commitments, the next trip and
 * unseen dating matches. Unread messages live on the header Inbox icon.
 * Passive peeks (friends stack, recent-chats list, saved count) are gone — each surface is single-homed in its own module.
 * When nothing needs attention, one empty state pointing at Plans and Meet.
 */
export function OverviewModule() {
  const { t } = useTranslation();
  const { user } = useAuth();
  // Dating peek is self-gated: only opted-in users see it (privacy parity
  // with /meet/dating). Matches are conversations → deep-link to Messages.
  const { data: intimateProfile } = useMyIntimateProfile();
  const { data: matches } = useIntimateMatches();
  const matchCount = matches?.length ?? 0;

  // Next 48h of agenda — imminent commitments only; the full horizon is Plans.
  const { from, to } = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 2);
    return { from: start, to: end };
  }, []);
  const { days, loading: agendaLoading } = useMyAgenda(from, to);

  const dayLabel = (key: string) => {
    const d = new Date(`${key}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((d.getTime() - today.getTime()) / 86_400_000);
    if (diff === 0) return t('hub.calendar.today', { defaultValue: 'Today' });
    if (diff === 1) return t('hub.calendar.tomorrow', { defaultValue: 'Tomorrow' });
    return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  };

  // People: pending friend requests, actionable inline.
  const {
    getPendingRequests,
    acceptFriendRequest,
    rejectFriendRequest,
    loading: relLoading,
  } = useUserRelationships();
  const { askSos, sosDialog } = useSosAsk();
  const requests = getPendingRequests();
  const requesterIds = requests.map((r) => r.user_id);
  const { data: requesterProfiles } = useQuery({
    queryKey: ['hub-overview', 'requesters', requesterIds],
    enabled: !!user && requesterIds.length > 0,
    queryFn: () => fetchProfilesByUserIds<ProfileRow>(requesterIds),
  });
  const profileOf = (id: string) => requesterProfiles?.find((p) => p.user_id === id);

  const { data: trips, isLoading: tripsLoading } = useTrips();
  const nextTrip = pickNextTrip(trips);
  const tripDates = (trip: TripListItem) =>
    trip.start_date && trip.end_date
      ? `${format(parseISO(trip.start_date), 'MMM d')} – ${format(parseISO(trip.end_date), 'MMM d, yyyy')}`
      : t('trips.card.fromDate', {
          defaultValue: 'From {{date}}',
          date: format(parseISO(trip.start_date!), 'MMM d, yyyy'),
        });

  // Friends online now — shown only when someone is, like every other section.
  const onlineFriends = useOnlineFriends(user?.id);
  const onlineCount = onlineFriends?.length ?? 0;

  const loading = agendaLoading || tripsLoading || (relLoading && requests.length === 0);
  const hasAgenda = days.some((d) => d.items.length > 0);
  const hasAnything =
    hasAgenda ||
    !!nextTrip ||
    requests.length > 0 ||
    onlineCount > 0 ||
    (!!intimateProfile && matchCount > 0);

  return (
    <div className="flex flex-col gap-10">
      {sosDialog}
      <h1 className="text-headline font-display">
        {t('hub.calendar.today', { defaultValue: 'Today' })}
      </h1>

      {loading ? (
        <TrackLoader size={20} />
      ) : !hasAnything ? (
        <div className="flex flex-col items-start gap-4 py-8">
          <p className="text-sm text-muted-foreground">
            {t('hub.overview.nothingNeedsYou', { defaultValue: 'Nothing needs you right now.' })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="soft">
              <LocalizedLink to="/hub/plans">
                {t('hub.modules.plans', { defaultValue: 'Plans' })}
              </LocalizedLink>
            </Button>
            <Button asChild variant="ghost">
              <LocalizedLink to="/meet">
                {t('hub.overview.meet', { defaultValue: 'Meet' })}
                <ArrowRight size={16} aria-hidden="true" />
              </LocalizedLink>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Next 48h — imminent commitments, grouped by day. */}
          {hasAgenda && (
            <OverviewSection
              icon={CalendarClock}
              title={t('hub.overview.next48h', { defaultValue: 'Next two days' })}
              to="/hub/plans"
              seeAllLabel={t('hub.overview.seePlans', { defaultValue: 'All plans' })}
            >
              <div className="flex flex-col gap-4">
                {days
                  .filter((day) => day.items.length > 0)
                  .map((day) => (
                    <div key={day.date} className="flex flex-col gap-2">
                      <h3 className="text-13 font-semibold uppercase tracking-wider text-muted-foreground">
                        {dayLabel(day.date)}
                      </h3>
                      {day.items.map((item) => (
                        <AgendaRow key={item.id} item={item} />
                      ))}
                    </div>
                  ))}
              </div>
            </OverviewSection>
          )}

          {/* Next trip — in progress, or the soonest dated one. */}
          {nextTrip && (
            <OverviewSection
              icon={Luggage}
              title={t('hub.overview.nextTrip', { defaultValue: 'Next trip' })}
              to="/trips"
              seeAllLabel={t('hub.overview.allTrips', { defaultValue: 'All trips' })}
            >
              <LocalizedLink
                to={`/trips/${nextTrip.id}`}
                className="flex flex-col gap-0.5 rounded-element px-4 py-2 bg-surface-container no-underline hover:bg-muted"
              >
                <span className="truncate text-sm font-medium text-foreground">
                  {resolveTripTitle(nextTrip, t)}
                </span>
                <span className="text-2xs text-muted-foreground">
                  {tripDates(nextTrip)} · {phaseStatusText(nextTrip, undefined, t)}
                </span>
              </LocalizedLink>
            </OverviewSection>
          )}

          {/* Pending friend requests — actionable inline. */}
          {requests.length > 0 && (
            <OverviewSection
              icon={Users}
              title={t('hub.overview.requests', { defaultValue: 'Friend requests' })}
              to="/hub/friends"
              seeAllLabel={t('hub.overview.allPeople', { defaultValue: 'All people' })}
            >
              <div className="flex flex-col gap-2">
                {requests.map((req) => {
                  const profile = profileOf(req.user_id);
                  const name = profile?.display_name || t('common.unknownUser', 'Someone');
                  return (
                    <div
                      key={req.id}
                      className="flex items-center gap-2 rounded-element px-4 py-2 bg-surface-container"
                    >
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={profile?.avatar_url || undefined} alt="" />
                        <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{name}</p>
                        <p className="truncate text-2xs text-muted-foreground">
                          {t('hub.overview.wantsToConnect', { defaultValue: 'Wants to connect' })}
                        </p>
                      </div>
                      <Button
                        variant="default"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={t('common.accept', 'Accept')}
                        disabled={relLoading}
                        onClick={() =>
                          askSos({
                            userId: req.user_id,
                            name: profile?.display_name,
                            when: 'accept',
                            run: () => acceptFriendRequest(req.id),
                          })
                        }
                      >
                        <Check className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={t('common.decline', 'Decline')}
                        disabled={relLoading}
                        onClick={() => rejectFriendRequest(req.id)}
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </OverviewSection>
          )}

          {/* Friends online now — who is around to message. */}
          {onlineCount > 0 && (
            <OverviewSection
              icon={Users}
              title={t('people.onlineFriends.title', 'Online now')}
              to="/hub/friends"
              seeAllLabel={t('people.onlineFriends.allFriends', 'All friends')}
            >
              <OnlineFriendsStrip friends={onlineFriends} variant="list" max={6} />
            </OverviewSection>
          )}

          {/* Dating matches — opted-in only, only when there are matches. */}
          {intimateProfile && matchCount > 0 && (
            <OverviewSection
              icon={Heart}
              title={t('hub.contacts.dating', { defaultValue: 'Dating' })}
              to="/messages?filter=matches"
              seeAllLabel={t('hub.overview.openMatches', { defaultValue: 'Open matches' })}
            >
              <p className="text-sm text-muted-foreground">
                {t('hub.overview.matchCount', {
                  defaultValue: '{{count}} matches',
                  count: matchCount,
                })}
              </p>
            </OverviewSection>
          )}
        </>
      )}

      {/* Members with things in common — renders only when there are people. */}
      {!loading && <SimilarMembersRail variant="compact" />}
    </div>
  );
}
