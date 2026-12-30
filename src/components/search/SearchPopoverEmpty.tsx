import type { ReactNode } from 'react';
import { ArrowRight, Clock } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { type SearchHit } from '@/lib/searchClient';
import { DESTINATIONS, INTENT_NAV } from '@/config/navigation';
import { RouteBullet } from '@/components/transit/RouteBullet';
import { Image } from '@/components/ui/Image';

export interface SearchPopoverEmptyProps {
  trending: SearchHit[];
  /** Whether `trending` is the personalized recommendations feed or plain trending. */
  source?: 'recommended' | 'trending';
  onSelectTrending: (hit: SearchHit) => void;
  onBrowse: (path: string) => void;
  onAsk: () => void;
  recents?: string[];
  onSelectRecent?: (term: string) => void;
  onClearRecents?: () => void;
}

/** The mock's eyebrow: small, loud, and the one sanctioned wide-tracked type. */
function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 pb-2 pt-4 sm:px-6 text-2xs font-bold uppercase tracking-label text-muted-foreground">
      {children}
    </div>
  );
}

/** Compact navigation links; recent queries receive a quiet bordered surface. */
const CHIP =
  'inline-flex cursor-pointer min-h-10 items-center gap-2 rounded-element bg-transparent px-2 py-2 text-13 font-semibold text-foreground transition-colors hover:bg-surface-container';

export function SearchPopoverEmpty({
  trending,
  source = 'trending',
  onSelectTrending,
  onBrowse,
  onAsk,
  recents = [],
  onSelectRecent,
  onClearRecents,
}: SearchPopoverEmptyProps) {
  const { t } = useTranslation();
  const tiles = trending.slice(0, 6);
  const recentItems = recents.slice(0, 5);
  const heading =
    source === 'recommended' ? t('search.forYou', 'For you') : t('search.trending', 'Trending');

  const covered = new Set(INTENT_NAV.flatMap((i) => [i.to, ...i.children.map((c) => c.to)]));
  const leftovers = DESTINATIONS.filter((d) => !covered.has(d.to));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {recentItems.length > 0 && onSelectRecent && (
        <>
          <div className="flex items-center justify-between px-4 pt-4 sm:px-6">
            <span className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
              {t('search.recent', 'Recent')}
            </span>
            {onClearRecents && (
              <button
                type="button"
                onClick={onClearRecents}
                aria-label={t('search.clearRecent', 'Clear')}
                className="min-h-8 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t('search.clearRecent', 'Clear')}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 px-4 pb-1 sm:px-6">
            {recentItems.map((term, i) => (
              <button
                key={`recent-${i}`}
                type="button"
                onClick={() => onSelectRecent(term)}
                className={`${CHIP} max-w-[200px] border border-border-hairline bg-surface-container/50`}
              >
                <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{term}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {tiles.length > 0 && (
        <>
          <Eyebrow>{heading}</Eyebrow>
          {/* Two-column cards, not a list: each says what it is (type mark or
              photo), what it is called and where. Trending hits rarely carry
              an image, so the card is built to look finished without one. */}
          <ul className="m-0 grid list-none grid-cols-1 gap-2 px-6 pb-2 min-[360px]:grid-cols-2">
            {tiles.map((hit) => {
              const name = (hit.title || hit.name || '') as string;
              if (!name) return null;
              const meta = [hit.city, hit.country].filter(Boolean).join(' · ');
              const img = hit.thumbnail_url || hit.optimized_url || hit.image_url || null;
              return (
                <li key={`trend-${hit.type}-${hit.id}`} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectTrending(hit)}
                    className="group flex h-full w-full cursor-pointer items-center gap-2 rounded-element bg-card p-2 text-left shadow-soft transition-colors hover:bg-surface-container"
                  >
                    {img ? (
                      <span className="w-10 shrink-0 overflow-hidden rounded-badge">
                        <Image
                          src={img}
                          alt=""
                          aspect="square"
                          rounded="none"
                          imageRole="thumb"
                          sizes="40px"
                          fallbackArtwork={
                            <span className="grid h-full place-items-center">
                              <RouteBullet type={hit.type} size={28} />
                            </span>
                          }
                        />
                      </span>
                    ) : (
                      <span className="grid size-10 shrink-0 place-items-center">
                        <RouteBullet type={hit.type} size={30} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words text-15 font-bold leading-tight group-hover:underline">
                        {name}
                      </span>
                      {meta && (
                        <span className="block truncate text-13 text-muted-foreground">{meta}</span>
                      )}
                    </span>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="mt-4 border-t border-border-hairline">
        <button
          type="button"
          onClick={onAsk}
          className="flex min-h-11 w-full items-center gap-2 border-b border-border-hairline px-6 py-4 text-left text-15 font-bold transition-colors hover:bg-surface-container"
        >
          {t('search.ask.entry', 'Ask the guide a question')}
          <span className="ml-auto shrink-0" aria-hidden>
            →
          </span>
        </button>

        {/* Every browse route stays reachable — the intent row is additive, never
          a replacement — but it is demoted behind a disclosure so the two
          models are not presented as peers. */}
        <details className="group/browse border-b border-border-hairline">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-6 py-4 text-15 font-bold transition-colors hover:bg-surface-container [&::-webkit-details-marker]:hidden">
            {t('header.intents.browseHeading', 'Browse everything')}
            <span
              className="ml-auto shrink-0 transition-transform group-open/browse:rotate-90"
              aria-hidden
            >
              →
            </span>
          </summary>
          <div className="px-6 pb-6">
            {/* Grouped by intent, as in the All sections sheet: the intent
                layer leads and each intent heads its own browse routes. */}
            {INTENT_NAV.map((intent) => (
              <div key={intent.id} className="mb-4 last:mb-0">
                <button
                  type="button"
                  onClick={() => onBrowse(intent.to)}
                  className="mb-2 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-label text-muted-foreground hover:text-foreground"
                >
                  <intent.icon size={14} aria-hidden />
                  {t(intent.labelKey, intent.fallback)}
                </button>
                <div className="flex flex-wrap gap-2">
                  {intent.children
                    .filter((c) => c.to !== intent.to)
                    .map((c) => (
                      <button
                        key={c.to}
                        type="button"
                        onClick={() => onBrowse(c.to)}
                        className={CHIP}
                      >
                        {t(c.labelKey, c.fallback)}
                      </button>
                    ))}
                </div>
              </div>
            ))}
            {leftovers.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {leftovers.map((item) => (
                  <button
                    key={item.to}
                    type="button"
                    onClick={() => onBrowse(item.to)}
                    className={CHIP}
                  >
                    {t(item.labelKey)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
