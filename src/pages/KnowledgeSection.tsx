import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { KnowledgeTopics } from '@/components/knowledge/KnowledgeTopics';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { KNOWLEDGE_SECTIONS, type KnowledgeSectionId } from '@/config/knowledgeSections';
import { useMeta } from '@/hooks/useMeta';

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

export default function KnowledgeSection({ section }: { section: KnowledgeSectionId }) {
  const { t } = useTranslation();
  const definition = KNOWLEDGE_SECTIONS.find((item) => item.id === section)!;
  const title = t(`knowledge.sections.${section}.label`, definition.label);
  const lede = t(`knowledge.sections.${section}.description`, definition.description);
  useMeta({ title, description: lede, canonicalPath: definition.to });
  return (
    <>
      <KnowledgeHeader section={section} title={title} lede={lede} />
      <PageContainer className="space-y-12">
        <nav aria-label={t('knowledge.relatedGuides', 'Guides & services')}>
          <ul className="m-0 flex list-none flex-wrap gap-x-8 gap-y-2 p-0">
            {RELATED_LINKS[section]?.map((link) => (
              <li key={link.key}>
                <LocalizedLink
                  to={link.to}
                  className="inline-flex min-h-11 items-center font-bold underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  {t(`knowledge.links.${link.key}`, link.label)}
                </LocalizedLink>
              </li>
            ))}
          </ul>
        </nav>
        <KnowledgeTopics section={section} />
      </PageContainer>
    </>
  );
}
