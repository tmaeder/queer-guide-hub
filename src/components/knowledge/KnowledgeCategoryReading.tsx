import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { KnowledgePhoto } from './KnowledgeSectionIntro';
import { knowledgeTopicPhoto } from '@/config/knowledgeEditorial';
import type { KnowledgeSectionId } from '@/config/knowledgeSections';
import type { CategoryTreeNode, CentralizedTag } from '@/hooks/useCentralizedTags';
import { TransitIcon } from '@/components/transit/TransitIcon';

const LINK =
  'group flex min-h-11 items-start justify-between gap-4 rounded-element py-4 no-underline hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground';

function ReadingLink({ tag }: { tag: CentralizedTag }) {
  return (
    <LocalizedLink to={`/tags/${tag.slug}`} className={LINK}>
      <div className="min-w-0">
        <span className="text-body-lg font-bold group-hover:underline">{tag.name}</span>
        {tag.description && (
          <p className="mt-2 line-clamp-3 text-body leading-relaxed text-muted-foreground">
            {tag.description}
          </p>
        )}
      </div>
      <TransitIcon name="arrow-right" size={20} className="mt-1 shrink-0" />
    </LocalizedLink>
  );
}

/** Receives the same publication- and age-filtered corpus as the category results. */
export function KnowledgeCategoryReading({
  tags,
  children,
  section,
  slug,
}: {
  tags: CentralizedTag[];
  children: CategoryTreeNode['children'];
  section: KnowledgeSectionId;
  slug: string;
}) {
  const { t } = useTranslation();
  const [feature, ...reads] = tags.slice(0, 4);
  const groups = children
    .map((category) => ({
      category,
      articles: tags.filter((tag) => tag.categories?.some((item) => item.id === category.id)),
    }))
    .filter((group) => group.articles.length > 0);

  return (
    <div className="space-y-16 md:space-y-20">
      {feature && tags.length > 1 && (
        <section aria-labelledby="category-start-heading">
          <h2
            id="category-start-heading"
            className="mb-8 text-balance font-display text-headline leading-tight md:text-display"
          >
            {t('knowledge.editorial.startReading', 'Find a starting point')}
          </h2>
          <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
            <div>
              <KnowledgePhoto photo={knowledgeTopicPhoto(section, slug)} />
              <ReadingLink tag={feature} />
            </div>
            <div>
              <h3 className="mb-2 font-display text-headline">
                {t('knowledge.editorial.readNext', 'Read next')}
              </h3>
              <ul className="m-0 list-none p-0">
                {reads.map((tag) => (
                  <li key={tag.id}>
                    <ReadingLink tag={tag} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
      {groups.length > 0 && (
        <section aria-labelledby="category-subjects-heading">
          <h2
            id="category-subjects-heading"
            className="mb-8 font-display text-headline leading-tight md:text-display"
          >
            {t('knowledge.editorial.explore', 'Explore by subject')}
          </h2>
          <div className="grid gap-x-12 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
            {groups.map(({ category, articles }) => (
              <div key={category.id}>
                <h3 className="font-display text-headline">
                  <LocalizedLink
                    to={`/tags/c/${category.slug}`}
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
                  >
                    {t(`knowledge.categories.${category.slug}`, category.name)}
                  </LocalizedLink>
                </h3>
                <ul className="m-0 list-none p-0">
                  {articles.slice(0, 3).map((tag) => (
                    <li key={tag.id}>
                      <ReadingLink tag={tag} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
