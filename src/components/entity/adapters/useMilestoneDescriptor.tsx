import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useMilestone } from '@/hooks/useMilestones';
import { buildMilestoneMeta } from '@/pages/MilestoneDetail.meta';
import {
  MilestoneHero,
  MilestoneLinkedEntities,
  MilestonePrevNext,
  MilestoneRelated,
  MilestoneSameYear,
  MilestoneSidebar,
  MilestoneSources,
  MilestoneStory,
  MilestoneWhatChanged,
} from '@/pages/MilestoneDetail.parts';
import type {
  EntityDescriptor,
  EntityDescriptorResult,
} from '@/components/entity/entityDescriptor';
import { AdminEditButton } from '@/components/admin/AdminEditButton';

/** Milestone adapter → normalised `EntityDescriptor` (text-first single scroll). */
export function useMilestoneDescriptor(slug: string | undefined): EntityDescriptorResult {
  const { t } = useTranslation();
  const { data: milestone, isLoading, error, refetch } = useMilestone(slug);

  const descriptor: EntityDescriptor | null = useMemo(() => {
    if (!milestone) return null;
    const links = milestone.links ?? [];
    return {
      source: 'milestone',
      id: milestone.id,
      slug: milestone.slug,
      title: milestone.title,
      hero: (
        <>
          <MilestoneHero milestone={milestone} />
          <div className="mb-6 flex justify-end">
            <AdminEditButton
              contentType="milestones"
              contentId={milestone.id}
              contentName={milestone.title}
              currentData={milestone as unknown as Record<string, unknown>}
              exportable
            />
          </div>
        </>
      ),
      sections: [
        {
          id: 'what-changed',
          when: Boolean(milestone.what_changed?.trim()),
          render: () => <MilestoneWhatChanged milestone={milestone} />,
        },
        {
          id: 'story',
          when: Boolean(milestone.description),
          render: () => <MilestoneStory milestone={milestone} />,
        },
        {
          id: 'linked',
          when: links.length > 0,
          render: () => <MilestoneLinkedEntities links={links} />,
        },
        {
          id: 'sources',
          when: milestone.sources.length > 0,
          render: () => <MilestoneSources milestone={milestone} />,
        },
        // Continuation, in one order: the immediate earlier/later step first,
        // then the rest of this country's timeline, then the same year
        // elsewhere. Travel suggestions stay in the sidebar ("Visit this
        // history") as a secondary next step.
        {
          id: 'prev-next',
          when: Boolean(milestone.prev || milestone.next),
          render: () => <MilestonePrevNext milestone={milestone} />,
        },
        {
          id: 'related',
          when: Boolean(milestone.country_id),
          render: () => <MilestoneRelated milestone={milestone} />,
        },
        { id: 'same-year', when: true, render: () => <MilestoneSameYear milestone={milestone} /> },
        // No `tags` section — MilestoneHero renders them at spine position S4
        // (breadcrumb → bullet → title → TAGS → action).
      ],
      sidebar: <MilestoneSidebar milestone={milestone} />,
      // The shell's SimilarItems rail is venue/org-typed; milestone "related"
      // lives in its own same-country section instead.
      related: null,
      mobileBar: null,
      overlays: null,
      // Entity-only trail — BreadcrumbBar prepends the Home crumb itself.
      breadcrumbs: [
        { label: t('milestones.breadcrumb', 'History'), href: '/history' },
        { label: milestone.title },
      ],
      meta: buildMilestoneMeta(milestone),
      personalization: null,
      trackView: { type: 'milestone', slug: milestone.slug, title: milestone.title },
    };
  }, [milestone, t]);

  return {
    descriptor,
    isLoading,
    error: error instanceof Error ? error : null,
    notFound: !isLoading && !milestone,
    refetch,
  };
}
