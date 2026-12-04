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
  return (
    <section aria-labelledby="above-fold-heading" className="min-w-0">
      {articles.length > 0 && (
        <>
          <h2 id="above-fold-heading" className="m-0 font-display text-headline leading-tight">
            {t('pages.news.latestHeadlines', 'Latest headlines')}
          </h2>
          <div>
            {articles.map((article) => (
              <NewsCard
                key={article.id}
                article={article}
                variant="editorial"
                density="compact"
                sourcesMap={sourcesMap}
                categoriesMap={categoriesMap}
                imageAsset={assets?.get(article.id)}
              />
            ))}
          </div>
        </>
      )}
      {editorsPick && (
        <div className="mt-6">
          <h2
            id={articles.length === 0 ? 'above-fold-heading' : undefined}
            className="m-0 font-display text-title leading-tight"
          >
            {t('pages.news.editorsPick', 'Editor’s pick')}
          </h2>
          <NewsCard
            article={editorsPick}
            variant="editorial"
            density="compact"
            sourcesMap={sourcesMap}
            categoriesMap={categoriesMap}
            imageAsset={assets?.get(editorsPick.id)}
          />
        </div>
      )}
    </section>
  );
}
