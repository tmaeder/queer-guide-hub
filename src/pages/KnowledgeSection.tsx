import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { KnowledgeTopics } from '@/components/knowledge/KnowledgeTopics';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { KNOWLEDGE_SECTIONS, type KnowledgeSectionId } from '@/config/knowledgeSections';
import { useMeta } from '@/hooks/useMeta';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { KNOWLEDGE_EDITORIAL, type EditorialKnowledgeSection } from '@/config/knowledgeEditorial';

const RELATED_LINKS: Partial<
  Record<KnowledgeSectionId, readonly { to: string; key: string; label: string }[]>
> = {
  identity: [
    { to: '/tags/health', key: 'health', label: 'Health' },
    { to: '/organizations', key: 'organizations', label: 'Community organizations' },
  ],
  culture: [
    { to: '/personalities', key: 'personalities', label: 'Personalities' },
    { to: '/history', key: 'history', label: 'History' },
    { to: '/events', key: 'events', label: 'Events' },
  ],
  rights: [
    { to: '/tags/rights-by-country', key: 'countries', label: 'Rights by country' },
    { to: '/tags/rights-by-country/trans', key: 'trans', label: 'Trans rights and safety' },
    { to: '/tags/rights-by-country/sources', key: 'sources', label: 'Sources and methodology' },
    { to: '/history', key: 'history', label: 'History' },
  ],
  safety: [
    { to: '/help', key: 'help', label: 'Help & crisis support' },
    { to: '/organizations?role=support', key: 'support', label: 'Support organizations' },
    { to: '/tags/sti-guide', key: 'sti', label: 'STI guide & testing' },
    { to: '/tags/chemsex#figure', key: 'consent', label: 'Consent diagram' },
    { to: '/tags/rights-by-country', key: 'countries', label: 'Rights by country' },
  ],
};

const LINK_FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground';

export default function KnowledgeSection({ section }: { section: EditorialKnowledgeSection }) {
  const { t } = useTranslation();
  const definition = KNOWLEDGE_SECTIONS.find((item) => item.id === section)!;
  const content = KNOWLEDGE_EDITORIAL[section];
  const { search } = useLocation();
  const title = t(`knowledge.sections.${section}.label`, definition.label);
  const lede = t(`knowledge.sections.${section}.description`, definition.description);
  const text = (key: string, fallback: string) =>
    t(`knowledge.editorial.${section}.${key}`, fallback);
  const arrow = <TransitIcon name="arrow-right" size={20} className="shrink-0" />;
  const photo = (item: typeof content.hero, priority = false) => (
    <figure className="m-0 min-w-0">
      <Image
        src={`/images/knowledge/${item.file}.webp`}
        alt={text(`photos.${item.file}`, item.alt)}
        aspect="auto"
        frameClassName="aspect-[4/3]"
        rounded="container"
        imageRole={priority ? 'hero' : 'cover'}
        objectPosition={item.position}
        priority={priority}
        sizes="(min-width: 1024px) 48vw, 100vw"
        fallbackEntityType="default"
        fallbackKey={item.file}
      />
      <figcaption>
        <a
          href={item.source}
          className={`inline-flex min-h-11 items-center underline-offset-4 hover:underline ${LINK_FOCUS}`}
        >
          <ImageCredit credit={item.credit} />
        </a>
      </figcaption>
    </figure>
  );

  useMeta({ title, description: lede, canonicalPath: definition.to });
  return (
    <>
      <KnowledgeHeader
        section={section}
        intro={
          <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
            <div className="min-w-0 pb-2 lg:pb-10">
              <h1 className="m-0 max-w-reading text-balance font-display text-display leading-tight md:text-hero">
                {title}
              </h1>
              <p className="mt-6 max-w-reading text-balance text-title leading-relaxed md:text-headline">
                {text('introduction', content.introduction)}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <LocalizedLink
                  to={
                    section === 'safety'
                      ? '/help'
                      : section === 'rights'
                        ? '/tags/rights-by-country'
                        : `${definition.to}${search}#start-reading`
                  }
                  className={`inline-flex min-h-11 items-center gap-4 rounded-element bg-foreground px-6 py-4 font-bold text-background no-underline hover:opacity-85 ${LINK_FOCUS}`}
                >
                  {section === 'safety'
                    ? t('knowledge.links.help', 'Help & crisis support')
                    : section === 'rights'
                      ? t('knowledge.links.countries', 'Rights by country')
                      : t('knowledge.editorial.startReading', 'Find a starting point')}
                  {arrow}
                </LocalizedLink>
                <LocalizedLink
                  to={`${definition.to}${search}#all-topics`}
                  className={`inline-flex min-h-11 items-center font-bold underline underline-offset-4 ${LINK_FOCUS}`}
                >
                  {t('knowledge.editorial.allTopics', 'Browse all topics')}
                </LocalizedLink>
              </div>
            </div>
            {photo(content.hero, true)}
          </div>
        }
      />
      <PageContainer className="space-y-16 md:space-y-20">
        <section id="start-reading" aria-labelledby="start-reading-heading">
          <div className="mb-8 max-w-reading">
            <h2
              id="start-reading-heading"
              className="text-balance font-display text-headline leading-tight md:text-display"
            >
              {text('startTitle', content.startTitle)}
            </h2>
            <p className="mt-4 text-body-lg leading-relaxed text-muted-foreground">
              {text('startDescription', content.startDescription)}
            </p>
          </div>
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-12">
            <article className="min-w-0">
              {photo(content.feature.photo)}
              <LocalizedLink
                to={content.feature.to}
                className={`group mt-2 block text-foreground no-underline ${LINK_FOCUS}`}
              >
                <div className="flex items-start justify-between gap-4">
                  <h3 className="text-balance font-display text-headline leading-tight group-hover:underline underline-offset-4">
                    {text('feature.title', content.feature.title)}
                  </h3>
                  {arrow}
                </div>
                <p className="mt-4 max-w-reading text-body-lg leading-relaxed text-muted-foreground">
                  {text('feature.description', content.feature.description)}
                </p>
              </LocalizedLink>
            </article>
            <div className="min-w-0">
              <h3 className="mb-4 text-title font-bold">
                {t('knowledge.editorial.readNext', 'Read next')}
              </h3>
              <ul className="m-0 list-none space-y-2 p-0">
                {content.reads.map((link, index) => (
                  <li key={link.to}>
                    <LocalizedLink
                      to={link.to}
                      className={`group flex min-h-11 items-start justify-between gap-6 rounded-container p-6 text-foreground no-underline hover:bg-muted ${LINK_FOCUS}`}
                    >
                      <div className="min-w-0">
                        <h4 className="text-title font-bold leading-snug group-hover:underline underline-offset-4">
                          {text(`reads.${index}.title`, link.title)}
                        </h4>
                        <p className="mt-2 text-body leading-relaxed text-muted-foreground">
                          {text(`reads.${index}.description`, link.description)}
                        </p>
                      </div>
                      {arrow}
                    </LocalizedLink>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="explore-section-heading"
          className="rounded-panel bg-card p-6 md:p-8"
        >
          <h2
            id="explore-section-heading"
            className="text-balance font-display text-headline leading-tight"
          >
            {t('knowledge.editorial.explore', 'Explore by subject')}
          </h2>
          <div className="mt-8 grid gap-10 md:grid-cols-3">
            {content.groups.map((group) => (
              <div key={group.slug} className="min-w-0">
                <h3 className="text-title font-bold leading-snug">
                  {text(`groups.${group.slug}.title`, group.title)}
                </h3>
                <p className="mt-4 text-body leading-relaxed text-muted-foreground">
                  {text(`groups.${group.slug}.description`, group.description)}
                </p>
                <ul className="mt-4 list-none p-0">
                  {group.links.map((link, index) => (
                    <li key={link.to}>
                      <LocalizedLink
                        to={link.to}
                        className={`inline-flex min-h-11 items-center py-2 font-bold text-foreground no-underline underline-offset-4 hover:underline ${LINK_FOCUS}`}
                      >
                        {text(`groups.${group.slug}.links.${index}`, link.title)}
                      </LocalizedLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <div id="all-topics">
          <KnowledgeTopics section={section} />
        </div>

        <nav
          aria-label={t('knowledge.relatedGuides', 'Guides & services')}
          className="rounded-panel bg-muted p-6 md:p-8"
        >
          <h2 className="font-display text-headline leading-tight">
            {t('knowledge.editorial.keepExploring', 'Keep exploring')}
          </h2>
          <ul className="mt-4 flex list-none flex-wrap gap-x-8 gap-y-2 p-0">
            {RELATED_LINKS[section]?.map((link) => (
              <li key={link.key}>
                <LocalizedLink
                  to={link.to}
                  className={`inline-flex min-h-11 items-center gap-4 font-bold no-underline underline-offset-4 hover:underline ${LINK_FOCUS}`}
                >
                  {t(`knowledge.links.${link.key}`, link.label)}
                  {arrow}
                </LocalizedLink>
              </li>
            ))}
          </ul>
        </nav>
      </PageContainer>
    </>
  );
}
