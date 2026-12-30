import { flagPalette } from '@/lib/cultural/themes';
import type { PrideFlag } from '@/lib/flags';
import { cn } from '@/lib/utils';

/**
 * A decorative transit-line derivative of a flag. It is intentionally not a
 * literal flag and must be accompanied by contextual text rather than used as
 * the flag's accessible representation.
 */
export function AdaptedFlagBundle({
  flag,
  className,
  label,
}: {
  flag: PrideFlag;
  className?: string;
  label?: string;
}) {
  const palette = flagPalette(flag);
  const center = (palette.length - 1) / 2;

  return (
    <svg
      viewBox="0 0 600 220"
      preserveAspectRatio="none"
      className={cn('block h-full w-full', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-cultural-art="adapted-flag-bundle"
      data-flag-id={flag.id}
    >
      {palette.map((color, index) => {
        const offset = (index - center) * 13;
        return (
          <path
            key={`${color}-${index}`}
            d={`M -20 ${150 + offset} C 120 ${150 + offset} 132 ${50 + offset} 286 ${58 + offset} C 430 ${66 + offset} 442 ${152 + offset} 620 ${112 + offset}`}
            fill="none"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
}
