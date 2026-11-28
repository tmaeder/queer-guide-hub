import { useTranslation } from 'react-i18next';
import { ExternalLink, Rss } from '@/components/icons';
import type { PodcastShow } from '@/hooks/usePodcasts';

/**
 * The show's "Follow" group: platform links an editor has filled, then the RSS
 * feed and the show's own site. Only links present in the data are shown, and
 * nothing here plays audio — listening lives in the latest-episode unit.
 */
export function ListenOnLinks({
  show,
}: {
  show: Pick<PodcastShow, 'apple_podcasts_url' | 'spotify_url' | 'youtube_url'> &
    Partial<Pick<PodcastShow, 'url' | 'website_url'>>;
}) {
  const { t } = useTranslation();
  type Link = { url?: string | null; label: string; rss?: boolean; nofollow?: boolean };
  const candidates: Link[] = [
    { url: show.apple_podcasts_url, label: t('podcasts.applePodcasts', 'Apple Podcasts') },
    { url: show.spotify_url, label: t('podcasts.spotify', 'Spotify') },
    { url: show.youtube_url, label: t('podcasts.youtube', 'YouTube') },
    // The feed and the show's own site are not editor-vetted platform links.
    { url: show.url, label: t('podcasts.rssFeed', 'RSS feed'), rss: true, nofollow: true },
    { url: show.website_url, label: t('podcasts.website', 'Website'), nofollow: true },
  ];
  const links = candidates.filter((l): l is Link & { url: string } => Boolean(l.url));
  if (links.length === 0) return null;
  return (
    <div className="mt-4">
      <h2 className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
        {t('podcasts.follow', 'Follow')}
      </h2>
      <ul className="mt-1 flex list-none flex-wrap gap-x-4 p-0">
        {links.map((l) => (
          <li key={l.label}>
            <a
              href={l.url}
              target="_blank"
              rel={l.nofollow ? 'nofollow noopener noreferrer' : 'noopener noreferrer'}
              className="inline-flex min-h-11 items-center gap-1.5 text-13"
            >
              {l.rss ? (
                <Rss className="size-4" aria-hidden />
              ) : (
                <ExternalLink className="size-4" aria-hidden />
              )}
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
