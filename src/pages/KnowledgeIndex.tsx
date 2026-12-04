import { useLocation, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { KnowledgePhoto } from '@/components/knowledge/KnowledgeSectionIntro';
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

const SECTION_TILES = [
  'bg-track-blue lg:col-span-3',
  'bg-track-pink lg:col-span-3',
  'bg-track-yellow lg:col-span-2',
  'bg-track-green lg:col-span-2',
  'bg-track-pink lg:col-span-2',
  'bg-track-blue lg:col-span-3',
  'bg-track-yellow lg:col-span-3',
  'bg-track-green lg:col-span-2',
  'bg-track-pink lg:col-span-2',
  'bg-track-blue lg:col-span-2',
];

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
  const { pathname, search } = useLocation();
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
      <PageContainer as="header" className="space-y-4 pb-0 md:pb-0">
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="grid min-w-0 content-start gap-4 lg:col-span-7">
            <div className="knowledge-overview-tile flex min-w-0 flex-col items-start rounded-panel bg-track-pink p-4 text-track-ring md:p-8">
              <h1 className="m-0 break-words text-balance font-display text-display leading-tight md:text-hero">
                {t('knowledge.title', 'Knowledge')}
              </h1>
              <p className="mt-6 max-w-reading text-balance text-title leading-relaxed">{lede}</p>
              <LocalizedLink
                to={{ pathname, search, hash: '#knowledge-sections' }}
                className="mt-8 inline-flex min-h-11 max-w-full items-center gap-4 rounded-element bg-track-ring px-6 py-4 font-bold text-white no-underline hover:underline underline-offset-4"
              >
                {t('knowledge.exploreSections', 'Explore sections')}
                <TransitIcon name="arrow-right" size={20} className="shrink-0" />
              </LocalizedLink>
            </div>
            <form
              className="knowledge-overview-tile rounded-panel bg-track-blue p-4 text-track-ring md:p-8"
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
                  className="min-h-11 scroll-mt-24 border-track-ring/40 bg-track-ring/5 text-track-ring placeholder:text-track-ring/70 focus-visible:ring-track-ring"
                  placeholder={t('knowledge.searchPlaceholder', 'Search by topic or keyword')}
                  maxLength={200}
                  required
                />
                <Button
                  type="submit"
                  className="min-h-11 bg-track-ring text-white hover:bg-track-ring/85"
                >
                  {t('common.search', 'Search')}
                </Button>
              </div>
            </form>
          </div>
          <div className="min-w-0 self-start rounded-panel bg-card p-4 md:p-8 lg:col-span-5">
            <KnowledgePhoto
              photo={{
                ...KNOWLEDGE_EDITORIAL.identity.feature.photo,
                alt: t(
                  'knowledge.overviewPhotoAlt',
                  'People sitting together in a room lined with bookshelves',
                ),
              }}
              priority
            />
          </div>
        </div>
      </PageContainer>
      <PageContainer>
        <nav
          id="knowledge-sections"
          aria-label={t('knowledge.navigation', 'Knowledge sections')}
          className="scroll-mt-24"
        >
          <h2 className="mb-4 text-balance font-display text-headline leading-tight md:text-display">
            {t('knowledge.exploreSections', 'Explore sections')}
          </h2>
          <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-6">
            {KNOWLEDGE_SECTIONS.map((section, index) => {
              const photo = KNOWLEDGE_PHOTOS_BY_SECTION[section.id];
              return (
                <li
                  key={section.id}
                  className={`knowledge-overview-tile min-w-0 ${SECTION_TILES[index] ?? 'bg-track-yellow lg:col-span-2'} rounded-panel text-track-ring`}
                >
                  <figure className="m-0 flex h-full min-w-0 flex-col">
                    <LocalizedLink
                      to={section.to}
                      className="group block flex-1 rounded-panel p-4 pb-0 text-track-ring no-underline md:p-8 md:pb-0"
                    >
                      <Image
                        src={`/images/knowledge/${photo.file}.webp`}
                        alt={t(`knowledge.editorial.${section.id}.photos.${photo.file}`, photo.alt)}
                        aspect="auto"
                        frameClassName="aspect-[4/3]"
                        rounded="container"
                        objectPosition={photo.position}
                        sizes={
                          index === 0 || index === 1 || index === 5 || index === 6
                            ? '(min-width: 640px) 50vw, 100vw'
                            : '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw'
                        }
                        fallbackEntityType="default"
                        fallbackKey={photo.file}
                      />
                      <div className="mt-6 flex min-h-11 items-start justify-between gap-4">
                        <h3 className="text-balance font-display text-headline leading-tight group-hover:underline underline-offset-4">
                          {t(`knowledge.sections.${section.id}.label`, section.label)}
                        </h3>
                        <TransitIcon name="arrow-right" size={24} className="mt-2 shrink-0" />
                      </div>
                      <p className="mt-4 max-w-reading text-body-lg leading-relaxed">
                        {t(`knowledge.sections.${section.id}.description`, section.description)}
                      </p>
                    </LocalizedLink>
                    <figcaption className="px-4 pb-4 pt-2 md:px-8 md:pb-8">
                      <a
                        href={photo.source}
                        className="inline-flex min-h-11 items-center no-underline underline-offset-4 hover:underline"
                      >
                        <ImageCredit credit={photo.credit} className="text-track-ring" />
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
