import { packPhotoGrid } from '@/components/ui/photoGrid';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { StoryCard } from '@/components/news/StoryCard';
import { useEntityImageAssets } from '@/hooks/useEntityImageAssets';

type Story = {
  id: string;
  slug?: string | null;
  title: string;
  article_count: number;
  hero_article_id?: string | null;
};

type HeroArticle = Record<string, unknown>;

interface StoryCollectionsBandProps {
  stories: Story[];
  heroes: Record<string, HeroArticle>;
  limit?: number;
}

export function StoryCollectionsBand({ stories, heroes, limit = 3 }: StoryCollectionsBandProps) {
  const visible = stories.slice(0, limit);
  const ids = visible.flatMap((s) => (s.hero_article_id ? [s.hero_article_id] : []));
  const { assets } = useEntityImageAssets('news_article', ids);
  if (visible.length === 0) return null;

  return (
    <section aria-labelledby="stories-band-heading" className="mb-12">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h2
            id="stories-band-heading"
            className="m-0 text-headline font-bold leading-tight tracking-tight"
          >
            Following the thread
          </h2>
          <p className="mt-2 text-sm text-muted-foreground max-w-xl leading-snug">
            Multi-article stories grouped by reporters and editors.
          </p>
        </div>
        <LocalizedLink
          to="/news/all?view=stories"
          className="inline-flex min-h-12 items-center text-sm whitespace-nowrap hover:underline no-underline text-foreground shrink-0"
        >
          All collections →
        </LocalizedLink>
      </div>
      <div ref={packPhotoGrid} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((s, index) => (
          <StoryCard
            key={s.id}
            tone={(['paper', 'green', 'ink'] as const)[index % 3]}
            imageAsset={s.hero_article_id ? assets.get(s.hero_article_id) : undefined}
            story={s as Parameters<typeof StoryCard>[0]['story']}
            hero={
              s.hero_article_id
                ? (heroes[s.hero_article_id] as Parameters<typeof StoryCard>[0]['hero'])
                : undefined
            }
          />
        ))}
      </div>
    </section>
  );
}
