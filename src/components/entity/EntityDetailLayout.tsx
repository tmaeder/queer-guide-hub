import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { KnowledgeBento } from '@/components/knowledge/KnowledgeBento';
import { type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { AnimatePresence, motion, useScroll, useSpring } from 'motion/react';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { PageContainer } from '@/components/layout/PageContainer';
import { useMotionTokens } from '@/lib/motion';

export interface EntityDetailTab {
  id: string;
  label: ReactNode;
  content: ReactNode;
}

export interface EntityDetailBreadcrumb {
  label: ReactNode;
  href?: string;
}

export interface EntityDetailLayoutProps {
  variant?: 'default' | 'knowledge';
  loading: boolean;
  error: Error | null;
  hero: ReactNode;
  tabs: EntityDetailTab[];
  sidebar?: ReactNode;
  related?: ReactNode;
  breadcrumbs?: EntityDetailBreadcrumb[];
  /** Entity type label (e.g. 'venue') — reserved for analytics/telemetry hooks */
  entityType: string;
  /** Entity id — reserved for analytics/telemetry hooks */
  entityId?: string;
}

/**
 * Generic layout shell for entity detail pages (ARCH-1 foundation).
 * Pages provide hero + tabs + optional sidebar; layout handles loading/error,
 * breadcrumbs, and tab state. Pages with custom needs can compose around this.
 */
export function EntityDetailLayout({
  variant = 'default',
  loading,
  error,
  hero,
  tabs,
  sidebar,
  related,
  breadcrumbs,
  entityType: _entityType,
  entityId: _entityId,
}: EntityDetailLayoutProps) {
  const { tweens } = useMotionTokens();
  // Publish the trail to the global breadcrumb bar (rendered in LayoutShell).
  useBreadcrumbs(breadcrumbs ?? null);

  // Tab state is encoded in the URL query string so /city/rabat?tab=map is
  // deep-linkable and browser back/forward steps through tabs naturally.
  // Falls back to the first tab when ?tab is missing or unknown.
  const [searchParams, setSearchParams] = useSearchParams();
  // Derived, not stored: every tab change writes ?tab, so the URL is the
  // single source of truth. Back/forward and late-arriving `tabs` (pages
  // pass `tabs=[]` while their query is in flight) need no sync effects.
  const urlTab = searchParams.get('tab');
  const activeTab = urlTab && tabs.some((t) => t.id === urlTab) ? urlTab : (tabs[0]?.id ?? '');

  const handleTabChange = (next: string) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === tabs[0]?.id) p.delete('tab');
        else p.set('tab', next);
        return p;
      },
      { replace: true },
    );
  };

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 200, damping: 30 });

  if (error) {
    return (
      <PageContainer data-testid="entity-detail-error">
        <Alert variant="destructive">
          <AlertTitle>Failed to load</AlertTitle>
          <AlertDescription>{error.message || 'Something went wrong.'}</AlertDescription>
        </Alert>
      </PageContainer>
    );
  }

  if (loading) {
    return (
      <PageContainer data-testid="entity-detail-loading">
        <Skeleton variant="rectangular" height={32} style={{ width: '40%' }} className="mb-4" />
        <Skeleton variant="rectangular" height={192} className="mb-6 rounded-container" />
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6">
          <Skeleton variant="rectangular" height={320} className="rounded-container" />
          <Skeleton variant="rectangular" height={240} className="rounded-container" />
        </div>
      </PageContainer>
    );
  }

  return (
    <>
      <motion.div
        style={{ scaleX, transformOrigin: '0%' }}
        className="fixed top-0 left-0 right-0 h-[2px] bg-foreground z-[1200]"
      />
      {variant === 'knowledge' && <KnowledgeHeader section="personalities" compact intro={<></>} />}
      <PageContainer
        data-testid="entity-detail-layout"
        className={variant === 'knowledge' ? 'knowledge-bento knowledge-personality' : undefined}
      >
        <KnowledgeBento enabled={variant === 'knowledge'}>
          {variant !== 'knowledge' && <div className="mb-6">{hero}</div>}

          <div
            className={
              variant === 'knowledge'
                ? 'knowledge-bento-lead'
                : `grid grid-cols-1 ${sidebar ? 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : ''} gap-6`
            }
          >
            <div className={variant === 'knowledge' ? 'knowledge-bento-story min-w-0' : 'min-w-0'}>
              {variant === 'knowledge' && <div className="knowledge-bento-opening">{hero}</div>}
              {tabs.length > 0 && (
                <Tabs value={activeTab} onValueChange={handleTabChange}>
                  {/* A lone tab is just chrome — render its panel directly. */}
                  {tabs.length > 1 && (
                    <TabsList>
                      {tabs.map((tab) => (
                        <TabsTrigger key={tab.id} value={tab.id}>
                          {tab.label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  )}
                  <AnimatePresence mode="wait" initial={false}>
                    {tabs.map((tab) =>
                      tab.id === activeTab ? (
                        <TabsContent key={tab.id} value={tab.id} forceMount>
                          <motion.div
                            key={tab.id}
                            initial={{ opacity: 0, filter: 'blur(4px)' }}
                            animate={{ opacity: 1, filter: 'blur(0px)' }}
                            exit={{ opacity: 0, filter: 'blur(4px)' }}
                            transition={tweens.fast}
                          >
                            {tab.content}
                          </motion.div>
                        </TabsContent>
                      ) : null,
                    )}
                  </AnimatePresence>
                </Tabs>
              )}
            </div>
            {sidebar && (
              <aside className={variant === 'knowledge' ? 'knowledge-bento-rail' : undefined}>
                {sidebar}
              </aside>
            )}
          </div>
          {related}
        </KnowledgeBento>
      </PageContainer>
    </>
  );
}

export default EntityDetailLayout;
