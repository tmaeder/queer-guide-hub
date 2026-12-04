import { NewsCard } from '@/components/news/NewsCard';
import type { Tables } from '@/integrations/supabase/types';
import type { EntityImageAsset } from '@/hooks/useEntityImageAssets';
import type { NewsCategory } from '@/hooks/useNews';
import { useTranslation } from 'react-i18next';

type Article = Tables<'news_articles'> & { news_sources?: Tables<'news_sources'> };

interface AboveTheFoldProps {
  articles: Article[];
  editorsPick?: Article;
  sourcesMap?: Record<string, { id: string; name: string; url?: string }>;
  categoriesMap?: Record<string, NewsCategory>;
  assets?: Map<string, EntityImageAsset>;
}

export function AboveTheFold({
  articles,
  editorsPick,
  sourcesMap,
  categoriesMap,
  assets,
}: AboveTheFoldProps) {
  const { t } = useTranslation();
  if (articles.length === 0 && !editorsPick) return null;
  const tones = ['ink', 'blue', 'yellow'] as const;
  return (
    <section aria-labelledby="above-fold-heading" className="contents">
      <h2 id="above-fold-heading" className="sr-only">
        {t('pages.news.latestHeadlines', 'Latest headlines')}
      </h2>
      {articles.map((article, index) => (
        <NewsCard
          key={article.id}
          article={article}
          variant="editorial"
          density="compact"
          tone={tones[index % tones.length]}
          mediaSide={index === 2}
          className={index === 2 ? 'md:col-span-2 xl:col-span-12' : 'xl:col-span-5'}
          sourcesMap={sourcesMap}
          categoriesMap={categoriesMap}
          imageAsset={assets?.get(article.id)}
        />
      ))}
      {editorsPick && (
        <div className="md:col-span-2 xl:col-span-12">
          <h2 className="mb-4 font-display text-headline">
            {t('pages.news.editorsPick', 'Editor’s pick')}
          </h2>
          <NewsCard
            article={editorsPick}
            variant="editorial"
            tone="green"
            mediaSide
            sourcesMap={sourcesMap}
            categoriesMap={categoriesMap}
            imageAsset={assets?.get(editorsPick.id)}
          />
        </div>
      )}
    </section>
  );
}
