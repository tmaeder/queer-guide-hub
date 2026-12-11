/**
 * FlagBanner — the member's pride flags as the profile header's top band,
 * in place of the track-colour band. Several flags sit side by side.
 *
 * The stripes stretch to fill the band; the overlay (chevron, ring, triangle,
 * heart, paw) keeps the flag's own proportions, pinned where it sits on the
 * real flag, so a ring stays a ring on a wide band. Colours come from the flag
 * records (src/lib/flags/); this file holds none.
 */

import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { FLAG_H, FLAG_W, FlagOverlayShape } from '@/components/tags/FlagSwatch';
import { knownFlags, type PrideFlag } from '@/lib/flags';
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

function BannerFlag({ flag, title }: { flag: PrideFlag; title: string }) {
  const weights = flag.stripes.map((s) => s.weight ?? 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const offsets = weights.map((_, i) => weights.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <div className="relative min-w-0 flex-1" title={title}>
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
  const names = flags.map((f) => t(f.nameKey, f.nameEn));

  return (
    <div
      role="img"
      aria-label={t('profile.flagsLabel', 'Flags: {{names}}', { names: names.join(', ') })}
      data-flag-banner=""
      className={cn('flex gap-0.5 border-b border-border-hairline bg-card', className)}
    >
      {flags.map((flag, i) => (
        <BannerFlag key={flag.id} flag={flag} title={names[i]} />
      ))}
    </div>
  );
}
