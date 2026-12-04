import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { NewsCard } from '@/components/news/NewsCard';
import type { Tables } from '@/integrations/supabase/types';
import type { EntityImageAsset } from '@/hooks/useEntityImageAssets';
import type { NewsCategory } from '@/hooks/useNews';

type Article = Tables<'news_articles'> & { news_sources?: Tables<'news_sources'> };

interface SectionBandProps {
  category: NewsCategory;
  articles: Article[];
  sourcesMap?: Record<string, { id: string; name: string; url?: string }>;
  categoriesMap?: Record<string, NewsCategory>;
  assets?: Map<string, EntityImageAsset>;
  dek?: string;
}

export function SectionBand({
  category,
  articles,
  sourcesMap,
  categoriesMap,
  assets,
  dek,
}: SectionBandProps) {
  if (articles.length === 0) return null;
  const [hero, ...rest] = articles;
  const tail = rest.slice(0, 3);

  return (
    <section aria-labelledby={`section-${category.slug}-heading`} className="mb-12">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h2
            id={`section-${category.slug}-heading`}
            className="m-0 text-headline font-bold leading-tight tracking-tight"
          >
            {category.name}
          </h2>
          {dek && <p className="mt-2 text-sm text-muted-foreground max-w-xl leading-snug">{dek}</p>}
        </div>
        <LocalizedLink
          to={`/news/all?category=${category.slug}`}
          className="inline-flex min-h-12 items-center text-sm whitespace-nowrap hover:underline no-underline text-foreground shrink-0"
        >
          View all →
        </LocalizedLink>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <NewsCard
          article={hero}
          variant="section-hero"
          tone="blue"
          className="md:col-span-2 xl:row-span-2"
          sourcesMap={sourcesMap}
          categoriesMap={categoriesMap}
          imageAsset={assets?.get(hero.id)}
        />
        {tail.map((article, index) => (
          <NewsCard
            key={article.id}
            article={article}
            variant="editorial"
            tone={(['yellow', 'green', 'ink'] as const)[index]}
            mediaSide={index === 2}
            className={index === 2 ? 'md:col-span-2' : ''}
            sourcesMap={sourcesMap}
            categoriesMap={categoriesMap}
            imageAsset={assets?.get(article.id)}
          />
        ))}
      </div>
    </section>
  );
}
