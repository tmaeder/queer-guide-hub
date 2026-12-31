import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { CategoryTreeNode, CentralizedTag } from '@/hooks/useCentralizedTags';
import { KnowledgePhoto } from './KnowledgeSectionIntro';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '@/config/knowledgeCategoryPhotos';
import type { EditorialPhoto } from '@/config/knowledgeEditorial';
import { TransitIcon } from '@/components/transit/TransitIcon';

const LINK =
  'group flex min-h-11 items-start justify-between gap-4 rounded-element py-4 text-current no-underline hover:underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground';

function ReadingLink({ tag, featured = false }: { tag: CentralizedTag; featured?: boolean }) {
  return (
    <LocalizedLink to={`/tags/${tag.slug}`} className={LINK}>
      <div className="min-w-0">
        <span
          className={
            featured
              ? 'font-sans font-bold tracking-tight text-headline leading-tight md:text-display break-words group-hover:underline'
              : 'text-body-lg font-bold break-words group-hover:underline'
          }
        >
          {tag.name}
        </span>
        {tag.description && (
          <p className="mt-2 line-clamp-3 text-body leading-relaxed text-current">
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
  photo,
}: {
  tags: CentralizedTag[];
  children: CategoryTreeNode['children'];
  photo: EditorialPhoto;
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
    <div className="space-y-12 md:space-y-16">
      {feature && tags.length > 1 && (
        <section aria-labelledby="category-start-heading">
          <h2
            id="category-start-heading"
            className="mb-6 text-balance font-sans font-bold tracking-tight text-headline leading-tight md:text-display"
          >
            {t('knowledge.editorial.startReading', 'Find a starting point')}
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 rounded-panel bg-card p-4 md:p-8">
              <ReadingLink tag={feature} featured />
            </div>
            <div className="min-w-0 rounded-panel bg-card p-4 text-foreground md:p-8">
              <h3 className="mb-2 font-sans font-bold tracking-tight text-headline">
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
            className="mb-6 font-sans font-bold tracking-tight text-headline leading-tight md:text-display"
          >
            {t('knowledge.editorial.explore', 'Explore by subject')}
          </h2>
          <div ref={packPhotoGrid} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {groups.map(({ category, articles }) => (
              <div
                key={category.id}
                className="flex flex-col min-w-0 rounded-panel bg-card p-4 md:p-8"
              >
                <KnowledgePhoto photo={KNOWLEDGE_CATEGORY_PHOTOS[category.slug] ?? photo} />
                <h3 className="break-words font-sans font-bold tracking-tight text-headline">
                  <LocalizedLink
                    to={`/tags/c/${category.slug}`}
                    className="inline-flex min-h-11 items-center gap-4 text-foreground no-underline underline-offset-4 hover:underline"
                  >
                    {t(`knowledge.categories.${category.slug}`, category.name)}
                    <TransitIcon name="arrow-right" size={20} className="shrink-0" />
                  </LocalizedLink>
                </h3>
                <ul className="m-0 flex flex-1 flex-col justify-evenly list-none p-0">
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
