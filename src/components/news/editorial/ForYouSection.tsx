import { useMemo } from 'react';
import { NewsCard } from '@/components/news/NewsCard';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useEntityImageAssets } from '@/hooks/useEntityImageAssets';
import { useForYouNews } from '@/hooks/useNewsFront';
import type { Tables } from '@/integrations/supabase/types';
import type { NewsCategory } from '@/hooks/useNews';

type Article = Tables<'news_articles'>;

interface ForYouSectionProps {
  sourcesMap?: Record<string, { id: string; name: string; url?: string }>;
  categoriesMap?: Record<string, NewsCategory>;
  /** Article ids already shown above (lead/top/pick) so For You doesn't repeat them. */
  excludeIds?: string[];
}

/**
 * Personalized "For You" band — only rendered for signed-in users with at
 * least a couple of interest/geo matches. Ranked server-side by the
 * personalized score (followed tags + interests boosted, already-read demoted).
 */
export function ForYouSection({ sourcesMap, categoriesMap, excludeIds = [] }: ForYouSectionProps) {
  const { articles } = useForYouNews(8);

  const items = useMemo(() => {
    const exclude = new Set(excludeIds);
    return articles.filter((a) => !exclude.has(a.id)).slice(0, 4);
  }, [articles, excludeIds]);

  const ids = useMemo(() => items.map((a) => a.id), [items]);
  const { assets } = useEntityImageAssets('news_article', ids);

  // Need a real signal to justify a personalized rail — one match looks broken.
  if (items.length < 2) return null;

  const [hero, ...rest] = items as unknown as Article[];

  return (
    <section aria-labelledby="for-you-heading" className="mb-12">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h2
            id="for-you-heading"
            className="m-0 text-headline font-bold leading-tight tracking-tight"
          >
            Picked for you
          </h2>
          <p className="mt-2 text-sm text-muted-foreground max-w-xl leading-snug">
            Based on the tags and topics you follow.
          </p>
        </div>
        <LocalizedLink
          to="/hub/saved"
          className="inline-flex min-h-12 items-center text-sm whitespace-nowrap hover:underline no-underline text-foreground shrink-0"
        >
          Tune interests →
        </LocalizedLink>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <NewsCard
          article={hero}
          variant="section-hero"
          tone="green"
          className="md:col-span-2 xl:row-span-2"
          sourcesMap={sourcesMap}
          categoriesMap={categoriesMap}
          imageAsset={assets.get(hero.id)}
        />

        {rest.length > 0 && (
          <div className="contents">
            {rest.map((article, index) => (
              <NewsCard
                key={article.id}
                article={article}
                variant="editorial"
                tone={(['yellow', 'blue', 'ink'] as const)[index]}
                mediaSide={index === 2}
                className={index === 2 ? 'md:col-span-2' : ''}
                sourcesMap={sourcesMap}
                categoriesMap={categoriesMap}
                imageAsset={assets.get(article.id)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
