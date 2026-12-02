import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageIntro } from '@/components/layout/PageIntro';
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
      <KnowledgeHeader
        intro={
          <PageIntro title={t('knowledge.title', 'Knowledge')} lede={lede}>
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
                <Input id="knowledge-search" name="q" type="search" className="min-h-11" required />
                <Button type="submit">{t('common.search', 'Search')}</Button>
              </div>
            </form>
          </PageIntro>
        }
      />
    </>
  );
}

export default function KnowledgeIndex() {
  const [params] = useSearchParams();
  // Existing bookmarks and advanced search retain their filters and browser history.
  return BROWSE_PARAMS.some((name) => params.has(name)) ? <TagsIndex /> : <KnowledgeLanding />;
}
