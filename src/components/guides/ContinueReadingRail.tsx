import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useTranslation } from 'react-i18next';
import { useContinueReadingGuides } from '@/hooks/useGuideReadingProgress';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { resolveImageUrl } from '@/utils/resolveImageUrl';

/**
 * "Continue reading" rail — signed-in users only. Shows guides (any format)
 * with an in-progress guide_reads row. Renders nothing for anonymous users
 * or when nothing is in progress.
 */
export function ContinueReadingRail() {
  const { t } = useTranslation();
  const { data: items = [] } = useContinueReadingGuides(4);
  if (items.length === 0) return null;

  return (
    <section className="my-8" aria-labelledby="continue-reading-heading">
      <header className="mb-4">
        <h2
          id="continue-reading-heading"
          className="text-13 uppercase tracking-[0.15em] text-muted-foreground"
        >
          {t('guides.continueReading.title', 'Continue reading')}
        </h2>
      </header>
      <ul ref={packPhotoGrid} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {items.map((it) => {
          const hero = resolveImageUrl({ imageUrl: it.guide.hero_image_path });
          return (
            <li key={it.guide_id}>
              <LocalizedLink
                to={`/guides/${it.guide.slug}`}
                className="group flex gap-4 items-start rounded-element p-4 no-underline hover:bg-muted/40"
              >
                <div className="w-16 shrink-0 overflow-hidden rounded-element">
                  {hero ? (
                    <img
                      src={hero}
                      alt=""
                      loading="lazy"
                      className="block w-full h-auto max-h-24 object-contain"
                    />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-15 font-medium leading-snug line-clamp-2 group-hover:underline underline-offset-4">
                    {it.guide.title}
                  </p>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      aria-hidden
                      className="h-full bg-foreground"
                      style={{ width: `${Math.max(4, Math.min(100, it.scroll_pct))}%` }}
                    />
                  </div>
                  <p className="text-2xs uppercase tracking-wide text-muted-foreground mt-1">
                    {t('guides.continueReading.pctRead', '{{pct}}% read').replace(
                      '{{pct}}',
                      String(it.scroll_pct),
                    )}
                  </p>
                </div>
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
