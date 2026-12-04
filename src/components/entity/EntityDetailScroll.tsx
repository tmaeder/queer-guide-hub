import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { KnowledgeBento } from '@/components/knowledge/KnowledgeBento';
import { Fragment } from 'react';
import { motion, useScroll, useSpring } from 'motion/react';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { NearbyVenues } from '@/components/venues/NearbyVenues';
import { SimilarItems } from '@/components/discovery/SimilarItems';
import { MoreLikeThisByTag } from '@/components/tags/MoreLikeThisByTag';
import { EntityPersonalizationBand } from '@/components/entity/EntityPersonalizationBand';
import { PageContainer } from '@/components/layout/PageContainer';
import type { EntityDescriptor } from '@/components/entity/entityDescriptor';

export interface EntityDetailScrollProps {
  descriptor: EntityDescriptor | null;
  loading: boolean;
  error: Error | null;
}

/**
 * Single-scroll shell for entity detail pages (venues, organisations,
 * milestones). No tabs: it renders hero → personalisation band →
 * grid(sections | sidebar) → ONE related rail, plus the sticky mobile bar and
 * any overlays. The tabbed `EntityDetailLayout` still serves city/country.
 *
 * Framed by `PageContainer`, like every other page. It used to hand-roll
 * `container mx-auto px-4 py-8`, which the 2026-08-10 layout sweep fixed in the
 * sibling `EntityDetailLayout` but missed here — leaving these three types as
 * the last pages off the standard, capped by Tailwind's bare `.container`
 * (96rem, one breakpoint behind the viewport) with a flat 16px gutter while the
 * header breathed to 32px. No `flush`: this shell has no bands of its own and
 * LayoutShell's <main> contributes zero vertical, so `flush` would strip the
 * page's top and bottom air entirely.
 */
export function EntityDetailScroll({ descriptor, loading, error }: EntityDetailScrollProps) {
  // Publish the trail to the global breadcrumb bar (rendered in LayoutShell).
  useBreadcrumbs(descriptor?.breadcrumbs ?? null);

  // Scroll-progress bar — functional chrome (conveys reading position), not
  // decorative motion, so it stays under the design-system motion rule.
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

  if (loading || !descriptor) {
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

  const { hero, sections, sidebar, related, mobileBar, overlays, personalization } = descriptor;
  const visibleSections = sections.filter((s) => s.when !== false);
  const isKnowledge = descriptor.source === 'milestone';

  return (
    <>
      <motion.div
        style={{ scaleX, transformOrigin: '0%' }}
        className="fixed top-0 left-0 right-0 h-[2px] bg-foreground z-[1200]"
      />
      {isKnowledge && <KnowledgeHeader section="history" compact intro={<></>} />}
      <PageContainer
        data-testid="entity-detail-layout"
        className={isKnowledge ? 'knowledge-bento knowledge-milestone' : undefined}
      >
        <KnowledgeBento enabled={isKnowledge}>
          <div className={isKnowledge ? 'knowledge-bento-opening' : 'mb-6'}>{hero}</div>

          {personalization && (
            <EntityPersonalizationBand inputs={personalization} className="mb-6" />
          )}

          <div
            className={
              isKnowledge
                ? 'knowledge-bento-lead'
                : `grid grid-cols-1 ${sidebar ? 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : ''} gap-6`
            }
          >
            <div className={isKnowledge ? 'knowledge-bento-modules' : 'flex flex-col gap-10'}>
              {visibleSections.map((section) => (
                <Fragment key={section.id}>{section.render()}</Fragment>
              ))}
            </div>
            {sidebar && (
              <aside className={isKnowledge ? 'knowledge-bento-rail' : undefined}>{sidebar}</aside>
            )}
          </div>

          {related && (
            <div className={isKnowledge ? 'knowledge-bento-related-group' : 'pb-28 md:pb-12'}>
              {related.type === 'venue' ? (
                <NearbyVenues id={related.id} />
              ) : (
                <>
                  <SimilarItems
                    entity={{ type: related.type, id: related.id }}
                    title={related.title}
                    className="mt-10"
                  />
                  <MoreLikeThisByTag
                    entityType={related.type}
                    entityId={related.id}
                    className="mt-10"
                  />
                </>
              )}
            </div>
          )}
        </KnowledgeBento>
      </PageContainer>

      {overlays}
      {mobileBar}
    </>
  );
}

export default EntityDetailScroll;
