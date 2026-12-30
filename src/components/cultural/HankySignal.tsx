import { type HankyCodeEntry } from '@/lib/flags';
import type { HankySide } from '@/types/cultural';
import { cn } from '@/lib/utils';

export function HankyPocket({
  entry,
  side,
  size = 44,
  label,
}: {
  entry: HankyCodeEntry;
  side: HankySide;
  size?: number;
  label?: string;
}) {
  const left = side !== 'right';
  const right = side !== 'left';

  return (
    <svg
      viewBox="0 0 100 95"
      width={size}
      height={Math.round(size * 0.95)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-cultural-art="hanky-pocket"
    >
      <path
        d="M 8 8 H 92 V 62 L 50 88 L 8 62 Z"
        fill="hsl(var(--track-blue))"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      {left && <path d="M 10 5 L 48 46 L 14 44 Z M 10 5 L 48 46 L 38 14 Z" fill={entry.hex} />}
      {right && <path d="M 90 5 L 52 46 L 86 44 Z M 90 5 L 52 46 L 62 14 Z" fill={entry.hex} />}
      <path
        d={
          left && right
            ? 'M 10 5 L 48 46 M 90 5 L 52 46'
            : left
              ? 'M 10 5 L 48 46'
              : 'M 90 5 L 52 46'
        }
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HankySignalChip({
  entry,
  side,
  className,
  onClick,
}: {
  entry: HankyCodeEntry;
  side: HankySide;
  className?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <HankyPocket entry={entry} side={side} size={28} label={`${entry.colorEn}, ${side}`} />
      <span>{entry.colorEn}</span>
      <span className="rounded-badge bg-foreground px-2 py-0.5 font-display text-background">
        {side === 'both' ? 'L/R' : side === 'left' ? 'L' : 'R'}
      </span>
    </>
  );
  const classes = cn(
    'inline-flex items-center gap-2 rounded-badge bg-muted px-2 py-1 text-13 font-bold',
    className,
  );

  return onClick ? (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      aria-label={`Explain ${entry.colorEn}, ${side}`}
    >
      {content}
    </button>
  ) : (
    <span className={classes}>{content}</span>
  );
}

export function HankySignalLine({
  entry,
  side,
  className,
}: {
  entry: HankyCodeEntry;
  side: HankySide;
  className?: string;
}) {
  const points = side === 'both' ? ['left', 'right'] : [side];
  return (
    <svg viewBox="0 0 320 130" className={cn('block w-full', className)} aria-hidden="true">
      <path
        d="M 8 78 C 76 78 96 42 166 42 C 236 42 252 86 312 86"
        fill="none"
        stroke="hsl(var(--background))"
        strokeWidth="18"
        strokeLinecap="round"
      />
      <path
        d="M 8 78 C 76 78 96 42 166 42 C 236 42 252 86 312 86"
        fill="none"
        stroke={entry.hex}
        strokeWidth="12"
        strokeLinecap="round"
      />
      {points.map((point) => {
        const isLeft = point === 'left';
        return (
          <g key={point}>
            <circle
              cx={isLeft ? 92 : 238}
              cy={isLeft ? 42 : 88}
              r="15"
              fill="hsl(var(--background))"
              stroke="hsl(var(--foreground))"
              strokeWidth="3"
            />
            <text
              x={isLeft ? 92 : 238}
              y={isLeft ? 48 : 94}
              textAnchor="middle"
              fontSize="17"
              fontFamily="Anton, sans-serif"
              fill="hsl(var(--foreground))"
            >
              {isLeft ? 'L' : 'R'}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
