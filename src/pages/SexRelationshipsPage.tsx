import { FeedbackButton } from '@/components/feedback/FeedbackButton';
import { KnowledgeSectionIntro } from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_SECTION_PHOTOS } from '@/config/knowledgeEditorial';
import { KnowledgeTopics } from '@/components/knowledge/KnowledgeTopics';
import type { FormEvent } from 'react';
import { KinkTermsDirectory } from '@/components/kink/KinkTermsDirectory';
import { SexRelationshipsPhoto } from '@/components/knowledge/SexRelationshipsPhoto';
import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer, STICKY_RAIL_UNDER_HEADER } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useMeta } from '@/hooks/useMeta';

export default function SexRelationshipsPage() {
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const title = t('knowledge.sexRelationships', 'Sex & relationships');
  const lede = t('sexRelationships.lede');
  useMeta({
    title: t('sexRelationships.metaTitle'),
    description: lede,
    canonicalPath: '/tags/sex-relationships',
    selfCanonical: true,
  });

  const sections = [
    {
      id: 'well-being',
      links: ['libido', 'sexual-response-cycle', 'body-image'],
      category: 'sexual-health',
      photo: 'at-home' as const,
    },
    {
      id: 'positions',
      links: ['missionary', 'doggy-style', 'side'],
      category: 'sex-positions',
      photo: 'soft-light' as const,
    },
    {
      id: 'advice',
      links: ['communication', 'sexual-boundaries', 'masturbation'],
      category: 'practices-play',
      photo: 'shared-moment' as const,
    },
    {
      id: 'relationships',
      links: ['monogamy', 'polyamory', 'open-relationship'],
      category: 'relationship-structures',
      photo: 'sunlit-walk' as const,
    },
    {
      id: 'toys',
      links: ['sex-toy', 'vibrator', 'dildo', 'strap-on'],
      category: 'gear-aesthetics',
      photo: 'pleasure-objects' as const,
    },
    {
      id: 'kink-bdsm',
      links: ['kink', 'bdsm', 'bondage', 'aftercare'],
      category: 'bdsm-power-exchange',
      photo: 'metal-cuffs' as const,
    },
    {
      id: 'consent-safer-sex',
      links: ['consent', 'negotiation', 'sti-guide'],
      category: 'safer-sex',
      photo: 'coffee-hands' as const,
    },
  ];

  function searchGlossary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('q') ?? '').trim();
    navigate(query ? `/tags?${new URLSearchParams({ q: query })}` : '/tags');
  }

  return (
    <>
      <KnowledgeHeader
        section="sex-relationships"
        compact
        intro={
          <KnowledgeSectionIntro
            title={title}
            introduction={lede}
            photo={KNOWLEDGE_SECTION_PHOTOS['sex-relationships']}
            primary={{
              to: '#well-being',
              label: t('knowledge.editorial.startReading', 'Find a starting point'),
            }}
            secondary={{
              to: '#all-topics',
              label: t('knowledge.editorial.allTopics', 'Browse all topics'),
            }}
          >
            <form
              role="search"
              aria-label={t('sexRelationships.searchLabel')}
              onSubmit={searchGlossary}
              className="mt-6"
            >
              <label htmlFor="sex-relationships-search" className="block text-body font-bold">
                {t('sexRelationships.searchLabel')}
              </label>
              <div className="mt-2 flex max-w-reading gap-2">
                <Input
                  id="sex-relationships-search"
                  name="q"
                  type="search"
                  maxLength={200}
                  placeholder={t('sexRelationships.searchPlaceholder')}
                  className="min-h-11 min-w-0 flex-1 text-base md:text-base"
                />
                <Button type="submit" className="min-h-11">
                  {t('sexRelationships.search')}
                </Button>
              </div>
            </form>
          </KnowledgeSectionIntro>
        }
      />
      <PageContainer className="space-y-8 pt-6 md:space-y-12 md:pt-8">
        <nav
          aria-label={t('sexRelationships.topicsLabel')}
          className={`knowledge-overview-tile sticky ${STICKY_RAIL_UNDER_HEADER} z-20 rounded-panel bg-track-yellow p-4 text-track-ring`}
        >
          <ul className="m-0 flex list-none gap-6 overflow-x-auto p-0">
            {sections.map((section) => (
              <li key={section.id} className="shrink-0">
                <a
                  href={`#${section.id}`}
                  className="inline-flex min-h-11 items-center text-body text-track-ring no-underline hover:underline underline-offset-4"
                >
                  {t(`sexRelationships.topics.${section.id}.title`)}
                </a>
              </li>
            ))}
            <li className="shrink-0">
              <a
                href="#kinks-features"
                className="inline-flex min-h-11 items-center text-body text-track-ring no-underline hover:underline underline-offset-4"
              >
                {t('kinkHub.title', 'Kinks & features')}
              </a>
            </li>
          </ul>
        </nav>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          {sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              aria-labelledby={`${section.id}-heading`}
              className="min-w-0 scroll-mt-40 grid grid-cols-[minmax(0,1fr)_7rem] gap-4 rounded-panel bg-card p-4 sm:grid-cols-[minmax(0,1fr)_13.5rem] md:p-8 lg:grid-cols-[minmax(0,1fr)_8rem] last:lg:col-span-2"
            >
              <h2
                id={`${section.id}-heading`}
                className="col-span-2 row-start-1 break-words text-balance font-display text-headline leading-tight sm:col-span-1"
              >
                {t(`sexRelationships.topics.${section.id}.title`)}
              </h2>
              <p className="col-start-1 row-start-2 max-w-reading text-body leading-relaxed text-muted-foreground">
                {t(`sexRelationships.topics.${section.id}.description`)}
              </p>
              <ul className="col-span-2 row-start-3 m-0 grid list-none gap-x-6 p-0 sm:col-span-1 sm:col-start-1 xl:grid-cols-2">
                {section.links.map((slug) => (
                  <li key={slug} className="border-b border-border-hairline">
                    <LocalizedLink
                      to={`/tags/${slug}`}
                      className="group flex min-h-14 items-center justify-between gap-4 rounded-element py-4 text-body font-bold text-foreground no-underline underline-offset-4 transition-colors hover:text-muted-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    >
                      {t(`sexRelationships.entries.${slug}`)}
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-muted-foreground rtl:rotate-180"
                      >
                        <TransitIcon name="arrow-right" size={16} />
                      </span>
                    </LocalizedLink>
                  </li>
                ))}
              </ul>
              <LocalizedLink
                to={`/tags/c/${section.category}`}
                className="col-span-2 col-start-1 row-start-4 inline-flex min-h-11 items-center gap-2 justify-self-start text-13 underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sm:col-span-1"
              >
                {t(`sexRelationships.topics.${section.id}.browse`)}
                <TransitIcon name="arrow-right" size={16} />
              </LocalizedLink>
              <div className="col-start-2 row-start-2 min-w-0 sm:row-span-4 sm:row-start-1">
                <SexRelationshipsPhoto
                  photo={section.photo}
                  alt={t(`sexRelationships.photos.${section.photo}`)}
                  sizes="(min-width: 1024px) 128px, (min-width: 640px) 216px, 112px"
                />
              </div>
            </section>
          ))}
        </div>

        <KinkTermsDirectory id="kinks-features" />

        <section
          aria-labelledby="related-health-heading"
          className="knowledge-overview-tile rounded-panel bg-track-green p-4 text-track-ring md:p-8"
        >
          <h2
            id="related-health-heading"
            className="text-balance font-display text-headline leading-tight"
          >
            {t('sexRelationships.relatedTitle')}
          </h2>
          <p className="mt-4 max-w-reading text-body leading-relaxed">
            {t('sexRelationships.relatedDescription')}
          </p>
          <LocalizedLink
            to="/tags/health"
            className="mt-2 inline-flex min-h-11 items-center text-body font-bold text-track-ring underline underline-offset-4"
          >
            {t('sexRelationships.relatedLink')}
          </LocalizedLink>
        </section>
        <div id="all-topics" className="scroll-mt-24">
          <KnowledgeTopics section="sex-relationships" />
        </div>
        <div data-inline-contribution className="md:hidden">
          <FeedbackButton inline />
        </div>
      </PageContainer>
    </>
  );
}
