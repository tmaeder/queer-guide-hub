import { cn } from '@/lib/utils';
import { TRACK_BG, type Track } from '@/components/transit/routeBulletMap';

type Pt = readonly [number, number];
type Cubic = readonly [Pt, Pt, Pt, Pt];

/* The member's line, drawn in a 100×100 box that is stretched to the band.
   Stretching is linear, so a point's percentage position on the curve is the
   same before and after: the stations are placed in HTML at those percentages,
   which keeps them round where an SVG circle would be squashed. The line starts
   low on the left, where the avatar sits, so the avatar reads as its first stop. */
const SEGMENTS: readonly Cubic[] = [
  [
    [-2, 78],
    [20, 78],
    [28, 30],
    [50, 32],
  ],
  [
    [50, 32],
    [72, 34],
    [80, 74],
    [102, 50],
  ],
];
const STATIONS: readonly [segment: number, t: number][] = [
  [0, 0.92],
  [1, 0.45],
  [1, 0.86],
];

function pointAt([p0, p1, p2, p3]: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
  ];
}

const PATH = SEGMENTS.map(
  ([p0, p1, p2, p3], i) =>
    `${i === 0 ? `M${p0[0]} ${p0[1]} ` : ''}C${p1[0]} ${p1[1]} ${p2[0]} ${p2[1]} ${p3[0]} ${p3[1]}`,
).join(' ');

/**
 * The profile's top band: a plate in the member's track colour with their
 * line running across it. Decorative — the colour carries no meaning a reader
 * needs, so the whole band is hidden from assistive technology.
 */
export function ProfileRouteBand({ track, className }: { track: Track; className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-track={track}
      className={cn('relative overflow-hidden', TRACK_BG[track], className)}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
        focusable="false"
      >
        <path
          d={PATH}
          fill="none"
          className="stroke-card"
          strokeWidth={7}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {STATIONS.map(([segment, t]) => {
        const [x, y] = pointAt(SEGMENTS[segment], t);
        return (
          <span
            key={`${segment}-${t}`}
            className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-track-ring bg-card"
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        );
      })}
    </div>
  );
}
