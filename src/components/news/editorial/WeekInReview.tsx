import { ArrowRight } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { cleanTitle } from '@/utils/htmlDecode';
import type { Tables } from '@/integrations/supabase/types';
import { startOfWeek } from 'date-fns';

type Article = Tables<'news_articles'>;

interface WeekInReviewProps {
  articles: Article[];
}

export function WeekInReview({ articles }: WeekInReviewProps) {
  const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const thisWeek = articles.filter((a) => {
    if (!a.published_at) return false;
    return new Date(a.published_at) >= weekStart;
  });

  const topRead = [...thisWeek]
    .filter((a) => (a.views_count ?? 0) > 0)
    .sort((a, b) => (b.views_count ?? 0) - (a.views_count ?? 0))
    .slice(0, 5);

  // Nothing to rank yet: no section rather than a heading over an empty list.
  if (topRead.length === 0) return null;

  return (
    <section aria-labelledby="week-review-heading" className="mb-12">
      <h2 id="week-review-heading" className="m-0 font-display text-headline leading-tight">
        Most read
      </h2>

      <ol className="m-0 mt-6 flex list-none flex-col divide-y divide-border rounded-panel bg-card p-6 md:p-8">
        {topRead.map((a, i) => (
          <li key={a.id}>
            <LocalizedLink
              to={`/news/${a.slug}`}
              className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-4 no-underline hover:bg-surface-container"
            >
              <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-element bg-track-yellow font-sans text-title font-bold text-track-ring"
              >
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-base font-semibold leading-snug text-foreground group-hover:underline">
                  {cleanTitle(a.title ?? '')}
                </span>
                <span className="mt-2 inline-flex text-xs text-muted-foreground">
                  {(a.views_count ?? 0).toLocaleString()} reads
                </span>
              </span>
              <ArrowRight size={20} aria-hidden className="text-muted-foreground" />
            </LocalizedLink>
          </li>
        ))}
      </ol>
    </section>
  );
}
