import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { KNOWLEDGE_SECTIONS } from '@/config/knowledgeSections';
import { cn } from '@/lib/utils';
import type { CategoryTreeNode } from '@/hooks/useCentralizedTags';

interface KnowledgeCategoryRailProps {
  tree: CategoryTreeNode[];
  activeSlug: string | null;
  paramsSuffix: string;
  counts?: Record<string, number>;
  orientation?: 'vertical' | 'horizontal';
  className?: string;
}

export function KnowledgeCategoryRail({
  tree,
  activeSlug,
  paramsSuffix,
  counts,
  orientation,
  className,
}: KnowledgeCategoryRailProps) {
  const { t } = useTranslation();
  const categories = tree.flatMap((parent) => [parent, ...parent.children]);
  return (
    <nav
      aria-label={t('knowledge.browseSections', 'Browse Knowledge sections')}
      className={cn('space-y-4', className)}
    >
      <LocalizedLink
        to={`/tags${paramsSuffix}`}
        className="inline-flex min-h-11 items-center font-bold underline underline-offset-4"
      >
        {t('knowledge.searchAll', 'Search Knowledge')}
      </LocalizedLink>
      <div
        className={cn(
          'space-y-4',
          orientation === 'horizontal' && 'grid gap-4 space-y-0 sm:grid-cols-2',
        )}
      >
        {KNOWLEDGE_SECTIONS.map((section) => {
          const children = categories.filter((category) =>
            section.categories.includes(category.slug),
          );
          const active = section.categories.includes(activeSlug ?? '');
          return (
            <details key={section.id} open={active || undefined}>
              <summary className="flex min-h-11 cursor-pointer items-center rounded-element px-2 font-bold hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
                {t(`knowledge.sections.${section.id}.label`, section.label)}
              </summary>
              <ul className="m-0 list-none p-0 ps-4">
                <li>
                  <LocalizedLink
                    to={section.to}
                    className="inline-flex min-h-11 items-center text-13 underline underline-offset-4"
                  >
                    {t('knowledge.openSection', 'Open section')}
                  </LocalizedLink>
                </li>
                {children.map((category) => (
                  <li key={category.id}>
                    <LocalizedLink
                      to={`/tags/c/${category.slug}${paramsSuffix}`}
                      aria-current={category.slug === activeSlug ? 'page' : undefined}
                      className={cn(
                        'flex min-h-11 items-center justify-between gap-2 rounded-element px-2 text-13 hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
                        category.slug === activeSlug && 'bg-foreground text-background',
                      )}
                    >
                      <span>{t(`knowledge.categories.${category.slug}`, category.name)}</span>
                      {counts && <span className="tabular-nums">{counts[category.name] ?? 0}</span>}
                    </LocalizedLink>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </nav>
  );
}
