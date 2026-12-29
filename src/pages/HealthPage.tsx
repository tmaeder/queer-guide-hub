import {
  KnowledgeSectionIntro,
  KnowledgeSectionLinks,
} from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_SECTION_PHOTOS } from '@/config/knowledgeEditorial';
import { KnowledgeTopics } from '@/components/knowledge/KnowledgeTopics';
import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { useMeta } from '@/hooks/useMeta';
import { cn } from '@/lib/utils';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { HealthChartPreview } from '@/components/health/HealthChartPreview';

const PHOTOS = {
  sexual: {
    src: 'https://images.pexels.com/photos/2306813/pexels-photo-2306813.jpeg',
    source: 'https://www.pexels.com/photo/four-women-posing-for-photo-2306813/',
    photographer: 'Rosemary Ketchum',
  },
  testing: {
    src: 'https://images.pexels.com/photos/4918531/pexels-photo-4918531.jpeg',
    source: 'https://www.pexels.com/photo/happy-couple-doing-candid-poses-4918531/',
    photographer: 'RDNE Stock project',
  },
  support: {
    src: 'https://images.pexels.com/photos/17647939/pexels-photo-17647939.jpeg',
    source: 'https://www.pexels.com/photo/people-wearing-pride-t-shirts-17647939/',
    photographer: 'Ph Belu Jurado',
  },
};

function PhotoCredit({ photo }: { photo: (typeof PHOTOS)[keyof typeof PHOTOS] }) {
  return (
    <a
      href={photo.source}
      className="inline-flex min-h-11 items-center px-4 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      <ImageCredit credit={`${photo.photographer} · Pexels`} />
    </a>
  );
}

export default function HealthPage() {
  const { t } = useTranslation();
  const title = t('knowledge.health', 'Health');
  const lede = t(
    'health.lede',
    'Sexual health, chemsex, mental well-being and gender-affirming care. Find a guide, understand a chart or look for support.',
  );
  useMeta({
    title: t('health.metaTitle', 'LGBTQ+ Health Guides & Resources'),
    description: lede,
    canonicalPath: '/tags/health',
    selfCanonical: true,
  });

  const sections = [
    {
      id: 'sexual-health',
      title: t('health.sexualTitle', 'Sexual health & testing'),
      description: t(
        'health.sexualDescription',
        'Understand transmission, protection and testing, then find a testing service.',
      ),
      links: [
        {
          to: '/tags/sti-guide',
          label: t('health.stiGuide', 'STI guide'),
          detail: t('health.stiDetail', 'Transmission, prevention and testing windows'),
        },
        {
          to: '/tags/sti-guide#testing-sites',
          label: t('health.testing', 'Find a testing site'),
          detail: t('health.testingDetail', 'HIV, STI and hepatitis testing services'),
        },
        {
          to: '/tags/sti-guide#protect-h',
          label: t('health.protection', 'Protection methods'),
          detail: t('health.protectionDetail', 'Condoms, vaccines, PrEP, PEP and U=U'),
        },
      ],
    },
    {
      id: 'chemsex',
      title: t('health.chemsexTitle', 'Chemsex & harm reduction'),
      description: t(
        'health.chemsexDescription',
        'Substance categories, motivations, combination risks and consent.',
      ),
      links: [
        {
          to: '/tags/chemsex#chemsex-wheel',
          label: t('health.wheel', 'Chemsex Wheel'),
          detail: t('health.wheelDetail', 'Seven substance categories and their effects'),
        },
        {
          to: '/tags/chemsex#pharmacosex',
          label: t('health.pharmacosex', 'Why people mix: the pharmacosex model'),
          detail: t('health.pharmacosexDetail', 'An interactive map of effects and motivations'),
        },
        {
          to: '/tags/interactions',
          label: t('health.interactions', 'Drug interaction chart'),
          detail: t(
            'health.interactionsDetail',
            'Check a combination and read its cited assessment',
          ),
        },
        {
          to: '/tags/chemsex#figure',
          label: t('health.consent', 'Consent diagram'),
          detail: t('health.consentDetail', 'Ongoing consent, capacity and stopping'),
        },
        {
          to: '/tags/chemsex#myths',
          label: t('health.facts', 'Chemsex myths & facts'),
          detail: t('health.factsDetail', 'Read the harm-reduction reference'),
        },
      ],
    },
    {
      id: 'topics',
      title: t('health.topicsTitle', 'Health topics'),
      description: t('health.topicsDescription', 'Browse the existing glossary by topic.'),
      links: [
        { to: '/tags/c/sexual-health', label: t('health.sexualTopic', 'Sexual health') },
        { to: '/tags/c/mental-health', label: t('health.mentalTopic', 'Mental health') },
        {
          to: '/tags/c/trans-health',
          label: t('health.transTopic', 'Trans health & gender-affirming care'),
        },
        {
          to: '/tags/c/physical-reproductive',
          label: t('health.bodyTopic', 'Body & reproductive health'),
        },
        {
          to: '/tags/c/substances-harm-reduction',
          label: t('health.substancesTopic', 'Substances & recovery'),
        },
      ],
    },
    {
      id: 'support',
      title: t('health.supportTitle', 'Find care & support'),
      description: t(
        'health.supportDescription',
        'Find an organization or support service. Check providers’ own websites for current services and eligibility.',
      ),
      links: [
        {
          to: '/organizations?role=support',
          label: t('health.organizations', 'Support organizations'),
        },
        { to: '/help', label: t('health.help', 'Help & crisis support') },
      ],
    },
  ] as const;

  const [sexual, chemsex, topics, support] = sections;
  const chartKinds = ['wheel', 'pharmacosex', 'interactions', 'consent'] as const;
  const linkClass =
    'group flex min-h-11 items-center justify-between gap-4 rounded-element p-4 text-foreground no-underline transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground';
  const arrow = (
    <span aria-hidden="true" className="shrink-0 rtl:rotate-180">
      <TransitIcon name="arrow-right" size={20} />
    </span>
  );

  return (
    <>
      <KnowledgeHeader
        section="health"
        intro={
          <KnowledgeSectionIntro
            title={title}
            introduction={lede}
            photo={KNOWLEDGE_SECTION_PHOTOS.health}
            primary={{
              to: '#sexual-health',
              label: t('health.sexualTitle', 'Sexual health & testing'),
            }}
            secondary={{
              to: '#all-topics',
              label: t('knowledge.editorial.allTopics', 'Browse all topics'),
            }}
          />
        }
      />
      <PageContainer className="space-y-12 md:space-y-16">
        <KnowledgeSectionLinks
          links={sections.map((item) => ({ to: `#${item.id}`, label: item.title }))}
        />
        <section id={sexual.id} aria-labelledby="sexual-health-heading" className="scroll-mt-24">
          <h2
            id="sexual-health-heading"
            className="font-sans font-bold tracking-tight text-headline leading-tight"
          >
            {sexual.title}
          </h2>
          <p className="mt-2 max-w-reading text-body leading-relaxed text-muted-foreground">
            {sexual.description}
          </p>
          <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <article className="overflow-hidden rounded-panel bg-card text-foreground">
              <LocalizedLink
                to={sexual.links[0].to}
                className="group grid text-foreground no-underline sm:grid-cols-2"
              >
                <Image
                  imageUrl={PHOTOS.sexual.src}
                  alt={t(
                    'health.photos.sexual',
                    'Friends smiling together with rainbow flags at Pride',
                  )}
                  aspect="auto"
                  rounded="none"
                  sizes="(min-width: 1024px) 34vw, (min-width: 640px) 50vw, 100vw"
                  frameClassName="aspect-[3/2] sm:aspect-auto sm:h-full sm:min-h-80"
                />
                <div className="flex flex-col justify-center p-6 md:p-8">
                  <h3 className="font-sans font-bold tracking-tight text-display leading-tight group-hover:underline underline-offset-4">
                    {sexual.links[0].label}
                  </h3>
                  <p className="mt-4 text-body-lg leading-relaxed">{sexual.links[0].detail}</p>
                  <span className="mt-6 flex justify-end">{arrow}</span>
                </div>
              </LocalizedLink>
              <PhotoCredit photo={PHOTOS.sexual} />
            </article>
            <div className="flex flex-col gap-4">
              <article className="overflow-hidden rounded-panel bg-card">
                <LocalizedLink
                  to={sexual.links[1].to}
                  className="group block text-foreground no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  <Image
                    imageUrl={PHOTOS.testing.src}
                    alt={t(
                      'health.photos.testing',
                      'Two people in rainbow shirts posing playfully outdoors',
                    )}
                    aspect="hero"
                    rounded="none"
                    objectPosition="50% 30%"
                    sizes="(min-width: 1024px) 33vw, 100vw"
                  />
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <h3 className="text-title font-bold group-hover:underline underline-offset-4">
                        {sexual.links[1].label}
                      </h3>
                      <p className="mt-2 text-13 leading-relaxed text-muted-foreground">
                        {sexual.links[1].detail}
                      </p>
                    </div>
                    {arrow}
                  </div>
                </LocalizedLink>
                <PhotoCredit photo={PHOTOS.testing} />
              </article>
              <LocalizedLink
                to={sexual.links[2].to}
                className={`${linkClass} flex-1 rounded-panel bg-card`}
              >
                <div>
                  <h3 className="text-body font-bold">{sexual.links[2].label}</h3>
                  <p className="mt-2 text-13 leading-relaxed text-muted-foreground">
                    {sexual.links[2].detail}
                  </p>
                </div>
                {arrow}
              </LocalizedLink>
            </div>
          </div>
        </section>

        <section id={chemsex.id} aria-labelledby="chemsex-heading" className="scroll-mt-24">
          <h2
            id="chemsex-heading"
            className="font-sans font-bold tracking-tight text-headline leading-tight"
          >
            {chemsex.title}
          </h2>
          <p className="mt-2 max-w-reading text-body leading-relaxed text-muted-foreground">
            {chemsex.description}
          </p>
          <ul className="mt-6 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-4">
            {chemsex.links.slice(0, 4).map((link, index) => (
              <li key={link.to}>
                <LocalizedLink
                  to={link.to}
                  className="group flex h-full flex-col overflow-hidden rounded-container bg-card text-foreground no-underline shadow-soft transition-colors hover:bg-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  <div className="aspect-[2/1] bg-surface-container p-4">
                    <HealthChartPreview kind={chartKinds[index]} />
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <h3 className="text-title font-bold leading-snug group-hover:underline underline-offset-4">
                      {link.label}
                    </h3>
                    <p className="mt-2 text-13 leading-relaxed text-muted-foreground">
                      {link.detail}
                    </p>
                    <span className="mt-4 flex flex-1 items-end justify-end">{arrow}</span>
                  </div>
                </LocalizedLink>
              </li>
            ))}
          </ul>
          <LocalizedLink
            to={chemsex.links[4].to}
            className={`${linkClass} mt-4 border-b border-border-hairline`}
          >
            <span className="font-bold">{chemsex.links[4].label}</span>
            {arrow}
          </LocalizedLink>
        </section>

        <section
          id={topics.id}
          aria-labelledby="topics-heading"
          className="scroll-mt-24 grid gap-4 rounded-panel bg-card p-4 md:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
        >
          <div>
            <h2
              id="topics-heading"
              className="font-sans font-bold tracking-tight text-headline leading-tight"
            >
              {topics.title}
            </h2>
            <p className="mt-2 text-body leading-relaxed text-muted-foreground">
              {topics.description}
            </p>
          </div>
          <ul className="m-0 grid list-none gap-x-6 p-0 sm:grid-cols-2">
            {topics.links.map((link) => (
              <li key={link.to} className="border-b border-border-hairline">
                <LocalizedLink to={link.to} className={linkClass}>
                  <span className="font-bold">{link.label}</span>
                  {arrow}
                </LocalizedLink>
              </li>
            ))}
          </ul>
        </section>

        <section
          id={support.id}
          aria-labelledby="support-heading"
          className="scroll-mt-24 overflow-hidden rounded-panel bg-card text-foreground"
        >
          <div className="grid md:grid-cols-2">
            <Image
              imageUrl={PHOTOS.support.src}
              alt={t(
                'health.photos.support',
                'Community gathering in Pride shirts on steps in Barcelona',
              )}
              aspect="auto"
              rounded="none"
              objectPosition="50% 48%"
              sizes="(min-width: 768px) 50vw, 100vw"
              frameClassName="aspect-[3/2] md:aspect-auto md:h-full"
            />
            <div className="p-6 md:p-8">
              <h2
                id="support-heading"
                className="font-sans font-bold tracking-tight text-headline leading-tight"
              >
                {support.title}
              </h2>
              <p className="mt-4 max-w-reading text-body leading-relaxed">{support.description}</p>
              <div className="mt-6 space-y-2">
                {support.links.map((link, index) => (
                  <LocalizedLink
                    key={link.to}
                    to={link.to}
                    className={cn(
                      linkClass,
                      index === 0
                        ? 'bg-foreground text-background hover:bg-foreground/90'
                        : 'text-foreground underline underline-offset-4 hover:text-foreground',
                    )}
                  >
                    <span className="font-bold">{link.label}</span>
                    {arrow}
                  </LocalizedLink>
                ))}
              </div>
            </div>
          </div>
          <PhotoCredit photo={PHOTOS.support} />
        </section>
        <section
          aria-labelledby="health-sources-heading"
          className="rounded-panel bg-card p-4 text-foreground md:p-8"
        >
          <h2
            id="health-sources-heading"
            className="font-sans font-bold tracking-tight text-headline leading-tight"
          >
            {t('knowledge.sources', 'Sources and references')}
          </h2>
          <ul className="mt-4 flex list-none flex-wrap gap-x-8 gap-y-2 p-0">
            {[
              { href: 'https://www.cdc.gov/sti/about/index.html', label: 'CDC' },
              { href: 'https://transcare.ucsf.edu/guidelines', label: 'UCSF Transgender Care' },
              { href: 'https://www.thedrugswheel.com/', label: 'The Drugs Wheel' },
            ].map((source) => (
              <li key={source.href}>
                <a
                  href={source.href}
                  className="inline-flex min-h-11 items-center text-body font-bold text-foreground underline underline-offset-4 hover:text-foreground"
                >
                  {source.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
        <div id="all-topics">
          <KnowledgeTopics section="health" />
        </div>
      </PageContainer>
    </>
  );
}
