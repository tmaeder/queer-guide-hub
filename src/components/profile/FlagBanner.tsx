/**
 * FlagBanner — the member's pride flags as the profile header's top band,
 * in place of the track-colour band. Several flags sit side by side. Each
 * flag is a button: tapping it opens what the flag is and what its stripes
 * mean, with a link to its glossary page.
 *
 * The stripes stretch to fill the band; the overlay (chevron, ring, triangle,
 * heart, paw) keeps the flag's own proportions, pinned where it sits on the
 * real flag, so a ring stays a ring on a wide band. Colours come from the flag
 * records (src/lib/flags/); this file holds none.
 */

import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { FLAG_H, FLAG_W, FlagOverlayShape, FlagSwatch } from '@/components/tags/FlagSwatch';
import { knownFlags, stripeMeanings, type PrideFlag } from '@/lib/flags';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useReferenceTaxonomy } from '@/hooks/useReferenceTaxonomy';

/** Where each overlay sits on the flag, so it stays there when the band is wide. */
function overlayAlign(flag: PrideFlag): string {
  switch (flag.overlay?.kind) {
    case 'circle':
      return 'xMidYMid meet';
    case 'paw':
      return 'xMaxYMid meet';
    default:
      // chevron, triangle, heart: on the hoist side
      return 'xMinYMid meet';
  }
}

function FlagArt({ flag }: { flag: PrideFlag }) {
  const weights = flag.stripes.map((s) => s.weight ?? 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const offsets = weights.map((_, i) => weights.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <>
      <svg
        viewBox={`0 0 ${FLAG_W} ${FLAG_H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
        aria-hidden="true"
      >
        {flag.stripes.map((stripe, i) => (
          <rect
            key={i}
            x={0}
            y={(FLAG_H * offsets[i]) / total}
            width={FLAG_W}
            // +0.5 closes the hairline gap a stretched viewBox leaves between stripes
            height={(FLAG_H * (stripe.weight ?? 1)) / total + 0.5}
            fill={stripe.hex}
          />
        ))}
      </svg>
      {flag.overlay && (
        <svg
          viewBox={`0 0 ${FLAG_W} ${FLAG_H}`}
          preserveAspectRatio={overlayAlign(flag)}
          className="absolute inset-0 size-full"
          aria-hidden="true"
        >
          <FlagOverlayShape flag={flag} />
        </svg>
      )}
    </>
  );
}

/** What the flag is: name, designer and year, stripe meanings, note, link. */
function FlagInfo({ flag, name }: { flag: PrideFlag; name: string }) {
  const { t } = useTranslation();
  const meanings = stripeMeanings(flag);
  const credit = [
    flag.designer && `${t('tags.detail.flag.designer', 'Designed by')} ${flag.designer}`,
    flag.year,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <FlagSwatch flag={flag} decorative className="h-6 w-10 shrink-0" />
        <p className="m-0 text-15 font-bold leading-tight">{name}</p>
      </div>
      {credit && <p className="m-0 text-13 text-muted-foreground">{credit}</p>}
      {meanings.length > 0 && (
        <ul
          aria-label={t('tags.detail.flag.stripes', 'What the stripes mean')}
          className="m-0 list-none p-0"
        >
          {meanings.map((stripe, i) => (
            <li key={i} className="flex items-center gap-2 py-0.5 text-13">
              <span
                aria-hidden="true"
                className="h-3 w-6 shrink-0 border border-border-hairline"
                style={{ backgroundColor: stripe.hex }}
              />
              {t(stripe.meaningKey ?? '', stripe.meaningEn ?? '')}
            </li>
          ))}
        </ul>
      )}
      {flag.noteEn && (
        <p className="m-0 text-13 text-muted-foreground">{t(flag.noteKey ?? '', flag.noteEn)}</p>
      )}
      {flag.flagTagSlug && (
        <LocalizedLink
          to={`/tags/${encodeURIComponent(flag.flagTagSlug)}`}
          className="text-13 font-bold underline underline-offset-4"
        >
          {t('profile.flagInfo.more', 'More about this flag')}
        </LocalizedLink>
      )}
    </div>
  );
}

export function FlagBanner({
  flagIds,
  className,
}: {
  flagIds: readonly string[];
  className?: string;
}) {
  useReferenceTaxonomy('pride_flag');
  const { t } = useTranslation();
  const flags = knownFlags(flagIds);
  if (flags.length === 0) return null;

  return (
    <div
      role="group"
      aria-label={t('tags.detail.flag.railPlural', 'Flags')}
      data-flag-banner=""
      className={cn('flex gap-0.5 border-b border-border-hairline bg-card', className)}
    >
      {flags.map((flag) => {
        const name = t(flag.nameKey, flag.nameEn);
        return (
          <Popover key={flag.id}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={name}
                className="relative block h-full min-w-0 flex-1 cursor-pointer p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <FlagArt flag={flag} />
              </button>
            </PopoverTrigger>
            <PopoverContent align="center" className="w-72">
              <FlagInfo flag={flag} name={name} />
            </PopoverContent>
          </Popover>
        );
      })}
    </div>
  );
}
