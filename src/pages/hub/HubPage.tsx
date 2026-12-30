import { PlansWorkspace } from '@/components/hub/modules/PlansWorkspace';
import { useTranslation } from 'react-i18next';
import { lazy, Suspense } from 'react';
import { AuthGate } from '@/components/layout/AuthGate';
import { HubShell } from '@/components/hub/HubShell';
import { OverviewModule } from '@/components/hub/modules/OverviewModule';
import { SavedModule } from '@/components/hub/modules/SavedModule';
import { ProgressTab } from '@/components/profile/tabs/ProgressTab';
import Feed from '@/pages/Feed';
import { useMeta } from '@/hooks/useMeta';
import type { HubModuleId } from '@/config/hubModules';

const ListingsModule = lazy(() =>
  import('@/components/hub/modules/ListingsModule').then((module) => ({
    default: module.ListingsModule,
  })),
);

const MODULE_TITLES: Record<HubModuleId, string> = {
  listings: 'My listings',
  overview: 'Today',
  plans: 'Plans',
  saved: 'Saved',
  friends: 'Friends',
  feed: 'Feed',
  progress: 'Progress',
};

/**
 * /hub — the signed-in member's own things. Public identity stays at
 * /user/:userId; public discovery lives in Meet. Every module, Feed included,
 * sits behind the same sign-in gate and is noindex.
 */
export default function HubPage({ module = 'overview' }: { module?: HubModuleId }) {
  const { t } = useTranslation();
  const isPublicFeed = module === 'feed';
  useMeta({
    title: isPublicFeed
      ? 'Community Feed — What Queer People Are Posting'
      : `${MODULE_TITLES[module]} · Hub`,
    description: isPublicFeed
      ? 'Recommendations, questions, meet-ups and news shared by Queer Guide members worldwide.'
      : undefined,
    canonicalPath: isPublicFeed ? '/hub/feed' : undefined,
    noIndex: !isPublicFeed,
  });

  const body =
    module === 'listings' ? (
      <Suspense fallback={null}>
        <ListingsModule />
      </Suspense>
    ) : module === 'feed' ? (
      <Feed embedded />
    ) : module === 'plans' ? (
      <PlansWorkspace />
    ) : module === 'saved' ? (
      <SavedModule />
    ) : module === 'progress' ? (
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            {t('hub.modules.progress', 'Progress')}
          </h1>
          <p className="text-13 text-muted-foreground">
            {t(
              'hub.progress.description',
              'Missions, level, streaks and recognition. Visible only to you.',
            )}
          </p>
        </header>
        <ProgressTab />
      </div>
    ) : (
      <OverviewModule />
    );

  const content = (
    <AuthGate
      title={t('hub.title', 'Your hub')}
      description={t('hub.signInDesc', 'Sign in to see your plans and saved places.')}
    >
      {body}
    </AuthGate>
  );

  // No PageContainer here: HubShell puts the nav in its own container above the
  // workspace's own, so wrapping it again nests two containers and doubles the
  // gutter.
  return <HubShell active={module}>{content}</HubShell>;
}
