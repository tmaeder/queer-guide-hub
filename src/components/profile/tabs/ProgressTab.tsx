import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ErrorBoundary, SectionErrorFallback } from '@/components/error/ErrorBoundary';
import { DomainBreakdown } from '@/components/score/DomainBreakdown';
import { MissionsRow } from '@/components/profile/MissionsRow';
import { VenuesPersonalStrip } from '@/components/venues/VenuesPersonalStrip';
import { AchievementsGrid } from '@/components/profile/progress/AchievementsGrid';
import { VisitedVenuesList } from '@/components/profile/progress/VisitedVenuesList';
import { StreaksPanel } from '@/components/profile/progress/StreaksPanel';
import { LocalSupporterBlock } from '@/components/profile/progress/LocalSupporterBlock';
import { LeaderboardPanel } from '@/components/profile/progress/LeaderboardPanel';
import { TrustTierLadder } from '@/components/profile/progress/TrustTierLadder';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useCommunityScore } from '@/hooks/useCommunityScore';

/** Each section is isolated so one failing gamification query can't blank the tab. */
function Guarded({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      section="profile-progress"
      fallback={({ error, onRetry }) => (
        <SectionErrorFallback message={error?.message} onRetry={onRetry} />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

/**
 * Own-only gamification surface. Absorbs the former /me/passport, /me/missions,
 * /me/leaderboard, /profile/tiers and /news/me pages. The nine sections are
 * grouped into a secondary segmented view (Score / Explore / Recognition) so
 * the surface is scannable instead of one long dump — and Radix unmounts the
 * inactive panels, so heavy queries (100-row leaderboard, full catalog) only
 * fire when their sub-tab is opened.
 */
export function ProgressTab() {
  const { data: score } = useCommunityScore();

  return (
    <div className="flex flex-col gap-6">
      <Tabs defaultValue="score" className="flex flex-col gap-6">
        <TabsList>
          <TabsTrigger value="score">Score</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="recognition">Recognition</TabsTrigger>
        </TabsList>

        <TabsContent value="score" className="flex flex-col gap-6">
          <Guarded>
            <MissionsRow />
          </Guarded>
          <Guarded>
            {score ? (
              <div className="flex flex-col gap-2">
                {score.weekly_delta !== 0 && (
                  <p className="px-1 text-13 tabular-nums text-muted-foreground">
                    {score.weekly_delta > 0 ? '+' : ''}
                    {score.weekly_delta} this week
                    {score.pointsToNext > 0 && ` · ${score.pointsToNext} to L${score.level + 1}`}
                  </p>
                )}
                <DomainBreakdown breakdown={score.domain_breakdown} />
              </div>
            ) : (
              <div className="h-20 rounded-element bg-card animate-pulse" />
            )}
          </Guarded>
          <Guarded>
            <StreaksPanel />
          </Guarded>
        </TabsContent>

        <TabsContent value="activity" className="flex flex-col gap-6">
          <Guarded>
            <VenuesPersonalStrip />
          </Guarded>
          <Guarded>
            <LocalSupporterBlock />
          </Guarded>
          <Guarded>
            <VisitedVenuesList />
          </Guarded>
          <Guarded>
            <LeaderboardPanel />
          </Guarded>
        </TabsContent>

        <TabsContent value="recognition" className="flex flex-col gap-6">
          <Guarded>
            <AchievementsGrid />
          </Guarded>
          <Guarded>
            <TrustTierLadder />
          </Guarded>
          <p className="text-13 text-muted-foreground">
            Account authenticity is separate from your tier.{' '}
            <LocalizedLink to="/settings/verification" className="underline underline-offset-4">
              See your verification status
            </LocalizedLink>
          </p>
        </TabsContent>
      </Tabs>
    </div>
  );
}
