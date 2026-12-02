import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useCentralizedTags } from '@/hooks/useCentralizedTags';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useSafeMode } from '@/providers/SafeModeProvider';
import {
  isKnowledgeArticle,
  knowledgeSectionForTag,
  KNOWLEDGE_SECTIONS,
  type KnowledgeSectionId,
} from '@/config/knowledgeSections';

/** The same public article policy and age gate apply in every section. */
export function KnowledgeTopics({
  section,
  queryParam = 'q',
  groupParam = 'topic',
}: {
  section: KnowledgeSectionId;
  queryParam?: string;
  groupParam?: string;
}) {
  const { t, i18n } = useTranslation();
  const { allTags, categoriesTree, loading, error, refreshTags } = useCentralizedTags();
  const safeMode = useSafeMode();
  const { affirmed, checking, affirm } = useAgeAffirmation();
  const [params, setParams] = useSearchParams();
  const query = params.get(queryParam) ?? '';
  const category = params.get(groupParam) ?? '';
  const definition = KNOWLEDGE_SECTIONS.find((item) => item.id === section)!;
  // Article assignments retain names and slugs even when the aggregate tree is unavailable.
  const categoryMap = new Map<string, { id: string; name: string; slug: string }>();
  for (const item of [
    ...categoriesTree.flatMap((parent) => [parent, ...parent.children]),
    ...allTags.flatMap((tag) => tag.categories ?? []),
  ]) {
    if (item.slug) categoryMap.set(item.slug, { id: item.id, name: item.name, slug: item.slug });
  }
  const sectionCategories = [...categoryMap.values()]
    .filter((item) => definition.categories.includes(item.slug))
    .sort((a, b) => definition.categories.indexOf(a.slug) - definition.categories.indexOf(b.slug));
  const hideAdult = !affirmed;
  const articles = useMemo(
    () =>
      allTags.filter((tag) => {
        if (!isKnowledgeArticle(tag) || knowledgeSectionForTag(tag)?.id !== section) return false;
        const names = tag.categories?.flatMap((item) => [item.name, item.parent_name]) ?? [];
        return !hideAdult || (!tag.is_adult && !names.some(safeMode.isAdultCategory));
      }),
    [allTags, hideAdult, safeMode, section],
  );
  const results = articles
    .filter((tag) => {
      const primary = tag.categories?.find((item) => item.is_primary) ?? tag.categories?.[0];
      return (
        (!category || primary?.slug === category) &&
        `${tag.name} ${tag.description ?? ''}`
          .toLocaleLowerCase(i18n.language)
          .includes(query.trim().toLocaleLowerCase(i18n.language))
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const groups = sectionCategories
    .map((item) => ({
      ...item,
      articles: results.filter((tag) => {
        const primary = tag.categories?.find((entry) => entry.is_primary) ?? tag.categories?.[0];
        return primary?.slug === item.slug;
      }),
    }))
    .filter((group) => group.articles.length > 0);
  const patch = (name: string, value: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );

  if (loading) return <TrackLoader label={t('knowledge.topics.loading', 'Loading topics…')} />;
  if (error)
    return (
      <div role="alert" className="rounded-container bg-muted p-6">
        <p>{t('knowledge.topics.error', 'Topics could not load. Try again.')}</p>
        <Button className="mt-4" onClick={() => void refreshTags()}>
          {t('common.retry', 'Try again')}
        </Button>
      </div>
    );

  return (
    <section aria-labelledby={`knowledge-topics-${section}`} className="space-y-8">
      <h2 id={`knowledge-topics-${section}`} className="font-display text-headline">
        {t('knowledge.topics.title', 'Browse topics')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-13 font-bold">
          <span className="block">{t('knowledge.topics.search', 'Search this section')}</span>
          <Input
            type="search"
            value={query}
            onChange={(event) => patch(queryParam, event.target.value)}
          />
        </label>
        <label className="space-y-2 text-13 font-bold">
          <span className="block">{t('knowledge.topics.category', 'Topic group')}</span>
          <select
            value={category}
            onChange={(event) => patch(groupParam, event.target.value)}
            className="min-h-11 w-full rounded-element border border-input bg-background px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            <option value="">{t('knowledge.topics.all', 'All topic groups')}</option>
            {sectionCategories.map((item) => (
              <option key={item.id} value={item.slug}>
                {t(`knowledge.categories.${item.slug}`, item.name)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {hideAdult &&
        !checking &&
        allTags.some(
          (tag) =>
            isKnowledgeArticle(tag) &&
            knowledgeSectionForTag(tag)?.id === section &&
            (tag.is_adult ||
              tag.categories?.some(
                (item) =>
                  safeMode.isAdultCategory(item.name) || safeMode.isAdultCategory(item.parent_name),
              )),
        ) && (
          <Button variant="outline" onClick={() => void affirm()}>
            {t('knowledge.topics.adult', 'I am 18 or older. Show adult topics')}
          </Button>
        )}
      <p role="status" className="text-13 text-muted-foreground">
        {t('knowledge.topics.count', 'Topics: {{count}}', { count: results.length })}
      </p>
      {groups.length === 0 && (
        <p className="max-w-reading text-body text-muted-foreground">
          {query || category
            ? t(
                'knowledge.topics.noMatches',
                'No matching topics. Try another search or topic group.',
              )
            : t(
                'knowledge.topics.empty',
                'No published topics available here yet. Use the guides and support links above.',
              )}
        </p>
      )}
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`topic-group-${group.slug}`}>
          <h3 id={`topic-group-${group.slug}`} className="text-title font-bold">
            {t(`knowledge.categories.${group.slug}`, group.name)}
          </h3>
          <ul className="mt-4 grid list-none gap-x-8 p-0 md:grid-cols-2">
            {group.articles.map((tag) => (
              <li key={tag.id} className="border-b border-border-hairline">
                <LocalizedLink
                  to={`/tags/${tag.slug}`}
                  className="block min-h-11 rounded-element py-4 text-foreground no-underline hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  <span className="font-bold underline-offset-4 hover:underline">{tag.name}</span>
                  {tag.description && (
                    <p className="mt-2 line-clamp-2 text-13 leading-relaxed text-muted-foreground">
                      {tag.description}
                    </p>
                  )}
                </LocalizedLink>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
