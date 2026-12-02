import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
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
    },
    {
      id: 'positions',
      links: ['missionary', 'doggy-style', 'side'],
      category: 'sex-positions',
    },
    {
      id: 'advice',
      links: ['communication', 'sexual-boundaries', 'masturbation'],
      category: 'practices-play',
    },
    {
      id: 'relationships',
      links: ['monogamy', 'polyamory', 'open-relationship'],
      category: 'relationship-structures',
    },
    {
      id: 'toys',
      links: ['sex-toy', 'vibrator', 'dildo', 'strap-on'],
      category: 'gear-aesthetics',
    },
    {
      id: 'kink-bdsm',
      links: ['kink', 'bdsm', 'bondage', 'aftercare'],
      category: 'bdsm-power-exchange',
    },
    {
      id: 'consent-safer-sex',
      links: ['consent', 'negotiation', 'sti-guide'],
      category: 'safer-sex',
    },
  ];

  function searchGlossary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('q') ?? '').trim();
    navigate(query ? `/tags?${new URLSearchParams({ q: query })}` : '/tags');
  }

  return (
    <>
      <KnowledgeHeader section="sex-relationships" title={title} lede={lede} />
      <PageContainer className="space-y-12 md:space-y-16">
        <div className="space-y-6">
          <form
            role="search"
            aria-label={t('sexRelationships.searchLabel')}
            onSubmit={searchGlossary}
          >
            <label htmlFor="sex-relationships-search" className="block text-body font-bold">
              {t('sexRelationships.searchLabel')}
            </label>
            <div className="mt-2 flex max-w-reading flex-col gap-2 sm:flex-row">
              <Input
                id="sex-relationships-search"
                name="q"
                type="search"
                maxLength={200}
                placeholder={t('sexRelationships.searchPlaceholder')}
                className="min-h-11 flex-1 text-base md:text-base"
              />
              <Button type="submit" className="min-h-11">
                {t('sexRelationships.search')}
              </Button>
            </div>
          </form>
          <nav aria-label={t('sexRelationships.topicsLabel')}>
            <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
              {sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="inline-flex min-h-11 items-center text-body underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  >
                    {t(`sexRelationships.topics.${section.id}.title`)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-heading`}
            className="scroll-mt-24 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12"
          >
            <div>
              <h2 id={`${section.id}-heading`} className="font-display text-headline leading-tight">
                {t(`sexRelationships.topics.${section.id}.title`)}
              </h2>
              <p className="mt-4 max-w-reading text-body leading-relaxed text-muted-foreground">
                {t(`sexRelationships.topics.${section.id}.description`)}
              </p>
              <LocalizedLink
                to={`/tags/c/${section.category}`}
                className="mt-2 inline-flex min-h-11 items-center text-body font-bold underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                {t(`sexRelationships.topics.${section.id}.browse`)}
              </LocalizedLink>
            </div>
            <ul className="m-0 list-none border-t border-border-hairline p-0">
              {section.links.map((slug) => (
                <li key={slug} className="border-b border-border-hairline">
                  <LocalizedLink
                    to={`/tags/${slug}`}
                    className="flex min-h-11 items-center rounded-element px-4 py-4 text-body font-bold text-foreground no-underline transition-colors hover:bg-muted hover:underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  >
                    {t(`sexRelationships.entries.${slug}`)}
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section
          aria-labelledby="related-health-heading"
          className="border-t border-border-hairline pt-8"
        >
          <h2 id="related-health-heading" className="font-display text-headline leading-tight">
            {t('sexRelationships.relatedTitle')}
          </h2>
          <p className="mt-4 max-w-reading text-body leading-relaxed text-muted-foreground">
            {t('sexRelationships.relatedDescription')}
          </p>
          <LocalizedLink
            to="/tags/health"
            className="mt-2 inline-flex min-h-11 items-center text-body font-bold underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {t('sexRelationships.relatedLink')}
          </LocalizedLink>
        </section>
      </PageContainer>
    </>
  );
}
