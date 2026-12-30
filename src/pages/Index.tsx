import { TransitIcon } from '@/components/transit/TransitIcon';
import React, { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { PUBLIC_CONTENT_LINKS } from '@/lib/seoMeta';
import { SubwayHero } from '@/components/home/subway/SubwayHero';
import { DeferredSection } from '@/components/home/DeferredSection';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { HomeRegionProvider } from '@/components/home/HomeRegionProvider';
import { HomeSectionError } from '@/components/home/HomeSectionError';
import { PageContainer } from '@/components/layout/PageContainer';
import { Skeleton } from '@/components/ui/skeleton';
import { lazyRetry } from '@/utils/lazyRetry';

const HomeContent = lazyRetry(() => import('@/components/home/HomeContent'));

// Reserve the shape of the first listings section while its chunk loads.
const contentPlaceholder = (
  <PageContainer aria-hidden="true">
    <Skeleton className="mb-6 h-10 w-2/3 max-w-80" />
    <div className="divide-y divide-border-hairline rounded-container bg-card">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex h-[74px] items-center gap-4 px-4">
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
          <Skeleton className="h-5 w-2/5" />
        </div>
      ))}
    </div>
  </PageContainer>
);

const Index = React.memo(() => {
  const { t } = useTranslation();
  return (
    // Region wraps the hero too, so the featured city matches the bands below.
    <HomeRegionProvider>
      <div className="min-h-screen">
        <SubwayHero />
        <PageContainer className="pb-6" flush>
          <nav aria-label={t('home.explore', 'Browse')}>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
              {PUBLIC_CONTENT_LINKS.map(({ href, label, labelKey }) => (
                <li key={href}>
                  <LocalizedLink
                    to={href}
                    className="group flex min-h-11 items-center justify-between gap-2 border-b-2 border-foreground py-2 text-15 font-bold no-underline"
                  >
                    <span className="min-w-0 break-words">{t(labelKey, label)}</span>
                    <TransitIcon
                      name="arrow-right"
                      size={18}
                      className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1 rtl:rotate-180"
                    />
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </nav>
        </PageContainer>
        <ErrorBoundary
          section="home-content"
          fallback={({ onRetry }) => (
            <PageContainer>
              <HomeSectionError onRetry={onRetry} />
            </PageContainer>
          )}
        >
          <DeferredSection rootMargin="200px 0px" fallback={contentPlaceholder}>
            <Suspense fallback={contentPlaceholder}>
              <HomeContent />
            </Suspense>
          </DeferredSection>
        </ErrorBoundary>
      </div>
    </HomeRegionProvider>
  );
});

Index.displayName = 'Index';
export default Index;
