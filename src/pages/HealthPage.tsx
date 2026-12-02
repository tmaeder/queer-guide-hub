import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { useMeta } from '@/hooks/useMeta';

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
  ];

  return (
    <>
      <KnowledgeHeader section="health" title={title} lede={lede} />
      <PageContainer className="space-y-12 md:space-y-16">
        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-heading`}
            className="scroll-mt-24 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12"
          >
            <div>
              <h2 id={`${section.id}-heading`} className="font-display text-headline leading-tight">
                {section.title}
              </h2>
              <p className="mt-4 max-w-reading text-body leading-relaxed text-muted-foreground">
                {section.description}
              </p>
            </div>
            <ul className="m-0 list-none border-t border-border-hairline p-0">
              {section.links.map((link) => (
                <li key={link.to} className="border-b border-border-hairline">
                  <LocalizedLink
                    to={link.to}
                    className="group flex min-h-11 items-center justify-between gap-4 rounded-element px-4 py-4 text-foreground no-underline transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  >
                    <span className="min-w-0">
                      <span className="block text-body font-bold group-hover:underline underline-offset-4">
                        {link.label}
                      </span>
                      {'detail' in link && (
                        <span className="mt-1 block text-13 leading-relaxed text-muted-foreground">
                          {link.detail}
                        </span>
                      )}
                    </span>
                    <span aria-hidden="true" className="shrink-0 rtl:rotate-180">
                      <TransitIcon name="arrow-right" size={20} />
                    </span>
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section
          aria-labelledby="health-sources-heading"
          className="border-t border-border-hairline pt-8"
        >
          <h2 id="health-sources-heading" className="font-display text-headline leading-tight">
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
                  className="inline-flex min-h-11 items-center text-body font-bold underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  {source.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </PageContainer>
    </>
  );
}
