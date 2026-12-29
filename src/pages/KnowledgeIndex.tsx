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

const GROUPS = [
  {
    key: 'personal',
    color: 'bg-track-green',
    label: 'Personal life',
    sections: ['identity', 'sex-relationships', 'health'],
  },
  {
    key: 'culture',
    color: 'bg-track-yellow',
    label: 'Culture & history',
    sections: ['culture', 'personalities', 'history', 'days'],
  },
  {
    key: 'world',
    color: 'bg-track-blue',
    label: 'Places & rights',
    sections: ['places', 'rights', 'safety'],
  },
] as const;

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
      <PageContainer as="header" className="pb-0 md:pb-0">
        <div className="grid items-center gap-6 rounded-panel bg-white bg-linear-to-r from-track-blue/15 to-track-blue/25 p-4 text-swatch-navy md:grid-cols-2 md:p-6 lg:gap-8 lg:p-8">
          <div className="min-w-0">
            <h1 className="m-0 break-words font-sans text-headline font-bold leading-tight tracking-tight text-swatch-navy sm:text-display md:text-headline lg:text-display xl:text-hero">
              {t('knowledge.title', 'Knowledge')}
            </h1>
            <p className="mt-4 max-w-reading text-pretty text-body sm:text-body-lg leading-relaxed">
              {lede}
            </p>
            <form
              className="mt-6 flex max-w-reading items-center gap-2 rounded-element bg-white p-2 text-track-ring"
              role="search"
              aria-label={t('knowledge.searchAll', 'Search Knowledge')}
              onSubmit={(event) => {
                event.preventDefault();
                const query = String(new FormData(event.currentTarget).get('q') ?? '').trim();
                if (query) navigate(`/tags?${new URLSearchParams({ q: query })}`);
              }}
            >
              <label htmlFor="knowledge-search" className="sr-only">
                {t('knowledge.searchAll', 'Search Knowledge')}
              </label>

              <Input
                id="knowledge-search"
                name="q"
                type="search"
                className="min-h-11 min-w-0 flex-1 scroll-mt-24 border-0 bg-transparent px-2 text-track-ring placeholder:text-track-ring/70 shadow-none"
                placeholder={t('common.search', 'Search')}
                maxLength={200}
                required
              />
              <Button
                type="submit"
                className="min-h-11 bg-swatch-navy px-2 text-white hover:bg-swatch-navy/90 sm:px-6"
              >
                <span className="sr-only sm:not-sr-only">{t('common.search', 'Search')}</span>
                <TransitIcon name="arrow-right" size={20} className="sm:hidden rtl:rotate-180" />
              </Button>
            </form>
            <div className="mt-4 flex flex-wrap gap-x-6">
              {GROUPS.map((group) => (
                <LocalizedLink
                  key={group.key}
                  to={{ pathname, search, hash: '#knowledge-' + group.key }}
                  className="inline-flex min-h-11 items-center gap-2 text-15 font-bold text-swatch-navy underline-offset-4 hover:underline"
                >
                  {t(`knowledge.directory.${group.key}`, group.label)}
                  <TransitIcon name="arrow-right" size={16} className="rotate-90" />
                </LocalizedLink>
              ))}
            </div>
          </div>
          <div className="min-w-0 [&_figcaption_span]:text-swatch-navy">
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
          <h2 className="mb-6 font-sans text-headline font-bold tracking-tight leading-tight text-swatch-navy dark:text-white md:text-display">
            {t('knowledge.exploreSections', 'Explore sections')}
          </h2>
          <div className="grid items-start gap-6 lg:grid-cols-3">
            {GROUPS.map((group) => (
              <section
                key={group.key}
                id={'knowledge-' + group.key}
                className="scroll-mt-24 min-w-0"
              >
                <h3
                  className={`mb-4 break-words rounded-container px-4 py-4 font-sans font-bold tracking-tight text-title leading-tight text-swatch-navy ${group.color}`}
                >
                  {t(`knowledge.directory.${group.key}`, group.label)}
                </h3>
                <ul className="m-0 grid list-none gap-6 p-0 sm:grid-cols-2 lg:grid-cols-1">
                  {group.sections.map((id) => {
                    const section = KNOWLEDGE_SECTIONS.find((item) => item.id === id)!;
                    const photo = KNOWLEDGE_PHOTOS_BY_SECTION[id];
                    return (
                      <li key={id} className="min-w-0 rounded-panel bg-card">
                        <figure className="m-0">
                          <LocalizedLink
                            to={section.to}
                            className="group block rounded-panel text-foreground no-underline"
                          >
                            <Image
                              src={`/images/knowledge/${photo.file}.webp`}
                              alt={t(`knowledge.editorial.${id}.photos.${photo.file}`, photo.alt)}
                              aspect="auto"
                              frameClassName="aspect-[16/10] rounded-b-none"
                              rounded="container"
                              objectPosition={photo.position}
                              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                              fallbackEntityType="default"
                              fallbackKey={photo.file}
                            />
                            <div className="break-words px-4 pt-4 xl:px-6">
                              <div className="flex items-start justify-between gap-2">
                                <h4 className="font-sans font-bold text-title tracking-tight text-swatch-navy dark:text-white leading-tight underline-offset-4 group-hover:underline">
                                  {t(`knowledge.sections.${id}.label`, section.label)}
                                </h4>
                                <TransitIcon
                                  name="arrow-right"
                                  size={24}
                                  className="mt-1 shrink-0 rtl:rotate-180"
                                />
                              </div>
                              <p className="mt-2 text-body leading-normal text-muted-foreground">
                                {t(`knowledge.sections.${id}.description`, section.description)}
                              </p>
                            </div>
                          </LocalizedLink>
                          <figcaption className="px-4 pb-4 pt-2 xl:px-6">
                            <a
                              href={photo.source}
                              className="inline-flex min-h-6 items-center no-underline underline-offset-4 hover:underline"
                            >
                              <ImageCredit credit={photo.credit} />
                            </a>
                          </figcaption>
                        </figure>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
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
