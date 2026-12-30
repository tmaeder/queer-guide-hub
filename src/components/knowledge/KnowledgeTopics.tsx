import { isKnowledgeArticle } from '@/lib/knowledge/indexPolicy';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { KnowledgePhoto } from '@/components/knowledge/KnowledgeSectionIntro';
import { knowledgeTopicPhoto } from '@/config/knowledgeEditorial';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useCentralizedTags, type CentralizedTag } from '@/hooks/useCentralizedTags';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useSafeMode } from '@/providers/SafeModeProvider';
import {
  knowledgeSectionForTag,
  KNOWLEDGE_SECTIONS,
  type KnowledgeSectionId,
} from '@/config/knowledgeSections';

const articleLink = (tag: CentralizedTag) => (
  <li key={tag.id} className="border-b border-border-hairline">
    <LocalizedLink
      to={`/tags/${tag.slug}`}
      className="group flex min-h-11 items-start justify-between gap-4 rounded-element py-4 text-foreground no-underline hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      <div className="min-w-0">
        <span className="break-words text-body-lg font-bold underline-offset-4 group-hover:underline">
          {tag.name}
        </span>
        {tag.description && (
          <p className="mt-2 line-clamp-3 text-body leading-relaxed text-muted-foreground">
            {tag.description}
          </p>
        )}
      </div>
      <TransitIcon name="arrow-right" size={16} className="mt-2 shrink-0" />
    </LocalizedLink>
  </li>
);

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
  const categoryMap = new Map<
    string,
    { id: string; name: string; slug: string; description?: string }
  >();
  for (const item of [
    ...categoriesTree.flatMap((parent) => [parent, ...parent.children]),
    ...allTags.flatMap((tag) => tag.categories ?? []),
  ]) {
    if (item.slug)
      categoryMap.set(item.slug, {
        id: categoryMap.get(item.slug)?.id ?? item.id,
        name: categoryMap.get(item.slug)?.name ?? item.name,
        slug: item.slug,
        description:
          ('description' in item ? item.description : undefined) ||
          categoryMap.get(item.slug)?.description,
      });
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
        <Button className="mt-4 min-h-11" onClick={() => void refreshTags()}>
          {t('common.retry', 'Try again')}
        </Button>
      </div>
    );

  return (
    <section aria-labelledby={`knowledge-topics-${section}`} className="space-y-8">
      <div className="max-w-reading">
        <h2
          id={`knowledge-topics-${section}`}
          className="text-balance font-sans font-bold tracking-tight text-headline leading-tight md:text-display"
        >
          {t('knowledge.topics.title', 'Browse topics')}
        </h2>
        <p className="mt-4 text-body-lg leading-relaxed text-muted-foreground">
          {t(
            'knowledge.topics.introduction',
            'Explore articles by subject, or search for a specific topic.',
          )}
        </p>
      </div>
      <div className="knowledge-section-search rounded-panel bg-card p-4 text-foreground md:p-8">
        <div className="grid gap-6 sm:grid-cols-2">
          <label className="space-y-2 text-body font-bold">
            <span className="block">{t('knowledge.topics.search', 'Search this section')}</span>
            <Input
              type="search"
              className="min-h-11 text-base"
              maxLength={200}
              placeholder={t('knowledge.topics.searchPlaceholder', 'Search by title or summary')}
              value={query}
              onChange={(event) => patch(queryParam, event.target.value)}
            />
          </label>
          <label className="space-y-2 text-body font-bold">
            <span className="block">{t('knowledge.topics.category', 'Topic group')}</span>
            <select
              value={category}
              onChange={(event) => patch(groupParam, event.target.value)}
              className="min-h-11 w-full rounded-element border border-input bg-background px-4 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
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
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <p role="status" className="text-13">
            {t('knowledge.topics.count', 'Topics: {{count}}', { count: results.length })}
          </p>
          {(query || category) && (
            <Button
              className="min-h-11 text-foreground hover:bg-muted hover:text-foreground"
              variant="ghost"
              onClick={() =>
                setParams(
                  (previous) => {
                    const next = new URLSearchParams(previous);
                    next.delete(queryParam);
                    next.delete(groupParam);
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              {t('knowledge.topics.clearFilters', 'Clear filters')}
            </Button>
          )}
        </div>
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
          <Button className="min-h-11" variant="outline" onClick={() => void affirm()}>
            {t('knowledge.topics.adult', 'I am 18 or older. Show adult topics')}
          </Button>
        )}
      {groups.length > 1 && (
        <nav
          aria-label={t('knowledge.topics.jumpToGroup', 'Jump to a subject')}
          className="rounded-panel bg-card p-4 text-foreground md:p-8"
        >
          <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
            {groups.map((group) => (
              <li key={group.id}>
                <a
                  href={`#topic-group-${group.slug}`}
                  className="inline-flex min-h-11 items-center gap-2 font-bold text-foreground no-underline underline-offset-4 hover:underline"
                >
                  {t(`knowledge.categories.${group.slug}`, group.name)}
                  <span className="font-normal tabular-nums">({group.articles.length})</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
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
      <div className="space-y-4">
        {groups.map((group) => (
          <section
            key={group.id}
            id={`topic-group-${group.slug}`}
            aria-labelledby={`topic-group-heading-${group.slug}`}
            className="min-w-0 scroll-mt-24 rounded-panel bg-card p-4 md:p-8 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8"
          >
            <div className="grid min-w-0 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_12rem] lg:block">
              <div className="min-w-0">
                <h3
                  id={`topic-group-heading-${group.slug}`}
                  className="break-words text-balance font-sans font-bold tracking-tight text-headline leading-tight"
                >
                  {t(`knowledge.categories.${group.slug}`, group.name)}
                </h3>
                <p className="mt-2 text-13 tabular-nums text-muted-foreground">
                  {t('knowledge.topics.groupCount', {
                    count: group.articles.length,
                    defaultValue:
                      group.articles.length === 1 ? '{{count}} article' : '{{count}} articles',
                  })}
                </p>
                {group.description && (
                  <p className="mt-4 text-body leading-relaxed text-muted-foreground">
                    {t(`knowledge.categoryDescriptions.${group.slug}`, group.description)}
                  </p>
                )}
              </div>
              <div className="min-w-0 lg:mt-6">
                <KnowledgePhoto photo={knowledgeTopicPhoto(section, group.slug)} />
              </div>
            </div>
            <div className="min-w-0">
              <ul className="mt-4 grid list-none content-start gap-x-8 p-0 md:grid-cols-2 lg:mt-0">
                {group.articles.map(articleLink)}
              </ul>
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
