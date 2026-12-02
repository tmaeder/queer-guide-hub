import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { KnowledgeSectionIntro } from '@/components/knowledge/KnowledgeSectionIntro';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { KNOWLEDGE_SECTIONS } from '@/config/knowledgeSections';
import { KNOWLEDGE_EDITORIAL, KNOWLEDGE_PHOTOS_BY_SECTION } from '@/config/knowledgeEditorial';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useMeta } from '@/hooks/useMeta';
import TagsIndex from './TagsIndex';

const BROWSE_PARAMS = [
  'q',
  'cat',
  'category',
  'profession',
  'view',
  'sort',
  'dir',
  'letter',
  'kind',
  'usage',
  'adult',
];

function KnowledgeLanding() {
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const lede = t(
    'knowledge.overview',
    'Queer identities, relationships, health, culture, people, history and rights. Choose a section or search for a topic.',
  );
  useMeta({
    title: t('knowledge.metaTitle', 'LGBTQ+ Knowledge & Guides'),
    description: lede,
    canonicalPath: '/tags',
  });
  return (
    <>
      <PageContainer as="header" className="pb-0 md:pb-0">
        <KnowledgeSectionIntro
          title={t('knowledge.title', 'Knowledge')}
          introduction={lede}
          photo={{
            ...KNOWLEDGE_EDITORIAL.identity.feature.photo,
            alt: t(
              'knowledge.overviewPhotoAlt',
              'People sitting together in a room lined with bookshelves',
            ),
          }}
          primary={{
            to: '#knowledge-sections',
            label: t('knowledge.exploreSections', 'Explore sections'),
          }}
        >
          <form
            className="mt-8 max-w-reading"
            role="search"
            aria-label={t('knowledge.searchAll', 'Search Knowledge')}
            onSubmit={(event) => {
              event.preventDefault();
              const query = String(new FormData(event.currentTarget).get('q') ?? '').trim();
              if (query) navigate(`/tags?${new URLSearchParams({ q: query })}`);
            }}
          >
            <label htmlFor="knowledge-search" className="mb-4 block text-title font-bold">
              {t('knowledge.searchAll', 'Search Knowledge')}
            </label>
            <div className="flex flex-col gap-4 sm:flex-row">
              <Input
                id="knowledge-search"
                name="q"
                type="search"
                className="min-h-11 scroll-mt-24"
                placeholder={t('knowledge.searchPlaceholder', 'Search by topic or keyword')}
                maxLength={200}
                required
              />
              <Button type="submit" className="min-h-11">
                {t('common.search', 'Search')}
              </Button>
            </div>
          </form>
        </KnowledgeSectionIntro>
      </PageContainer>
      <PageContainer>
        <nav
          id="knowledge-sections"
          aria-label={t('knowledge.navigation', 'Knowledge sections')}
          className="scroll-mt-24"
        >
          <h2 className="mb-8 text-balance font-display text-headline leading-tight md:text-display">
            {t('knowledge.exploreSections', 'Explore sections')}
          </h2>
          <ul className="m-0 grid list-none gap-x-8 gap-y-12 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {KNOWLEDGE_SECTIONS.map((section) => {
              const photo = KNOWLEDGE_PHOTOS_BY_SECTION[section.id];
              const headingId = `knowledge-section-${section.id}`;
              return (
                <li key={section.id} className="min-w-0">
                  <figure className="m-0">
                    <LocalizedLink
                      to={section.to}
                      aria-labelledby={`${headingId} ${headingId}-description`}
                      className="group block h-full rounded-container text-foreground no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
                    >
                      <Image
                        src={`/images/knowledge/${photo.file}.webp`}
                        alt={t(`knowledge.editorial.${section.id}.photos.${photo.file}`, photo.alt)}
                        aspect="auto"
                        frameClassName="aspect-[4/3]"
                        rounded="container"
                        objectPosition={photo.position}
                        sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                        fallbackEntityType="default"
                        fallbackKey={photo.file}
                      />
                      <div className="mt-6 flex min-h-11 items-start justify-between gap-4">
                        <h3
                          id={headingId}
                          className="text-balance font-display text-headline leading-tight group-hover:underline underline-offset-4"
                        >
                          {t(`knowledge.sections.${section.id}.label`, section.label)}
                        </h3>
                        <TransitIcon name="arrow-right" size={24} className="mt-2 shrink-0" />
                      </div>
                      <p
                        id={`${headingId}-description`}
                        className="mt-4 max-w-reading text-body-lg leading-relaxed text-muted-foreground"
                      >
                        {t(`knowledge.sections.${section.id}.description`, section.description)}
                      </p>
                    </LocalizedLink>
                    <figcaption>
                      <a
                        href={photo.source}
                        className="inline-flex min-h-11 items-center no-underline underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
                      >
                        <ImageCredit credit={photo.credit} />
                      </a>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        </nav>
      </PageContainer>
    </>
  );
}

export default function KnowledgeIndex() {
  const [params] = useSearchParams();
  // Existing bookmarks and advanced search retain their filters and browser history.
  return BROWSE_PARAMS.some((name) => params.has(name)) ? <TagsIndex /> : <KnowledgeLanding />;
}
