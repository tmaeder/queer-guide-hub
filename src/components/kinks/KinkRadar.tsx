export interface RadarSeries {
  name: string;
  /** 0-100, one per axis. */
  values: number[];
  /** Tailwind fill/stroke classes for the polygon. */
  className: string;
  dashed?: boolean;
}

interface KinkRadarProps {
  axes: { slug: string; label: string }[];
  series: RadarSeries[];
  selected: string | null;
  onSelect: (slug: string) => void;
}

const SIZE = 320;
const C = SIZE / 2;
const R = 120;

function point(i: number, n: number, value: number) {
  const a = (Math.PI * 2 * i) / n - Math.PI / 2;
  const r = (R * value) / 100;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
}

/**
 * Radar of category scores. Axes are numbered (20 labels do not fit round a
 * circle); the numbered list beside it is the legend and the keyboard-reachable
 * control. Clicking an axis number selects that category too.
 */
export function KinkRadar({ axes, series, selected, onSelect }: KinkRadarProps) {
  const n = axes.length;
  if (n < 3) return null;
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="h-auto w-full max-w-sm"
      role="img"
      aria-label={series.map((s) => s.name).join(', ')}
    >
      {[25, 50, 75, 100].map((ring) => (
        <polygon
          key={ring}
          points={axes.map((_, i) => point(i, n, ring).join(',')).join(' ')}
          className="fill-none stroke-border"
          strokeWidth={1}
        />
      ))}
      {axes.map((a, i) => {
        const [x, y] = point(i, n, 100);
        return (
          <line
            key={a.slug}
            x1={C}
            y1={C}
            x2={x}
            y2={y}
            className={a.slug === selected ? 'stroke-foreground' : 'stroke-border'}
            strokeWidth={a.slug === selected ? 2 : 1}
          />
        );
      })}
      {series.map((s) => (
        <polygon
          key={s.name}
          points={s.values.map((v, i) => point(i, n, Math.max(v, 2)).join(',')).join(' ')}
          className={s.className}
          strokeWidth={2}
          strokeDasharray={s.dashed ? '5 3' : undefined}
          strokeLinejoin="round"
        />
      ))}
      {axes.map((a, i) => {
        const [x, y] = point(i, n, 116);
        const active = a.slug === selected;
        return (
          <g
            key={a.slug}
            onClick={() => onSelect(a.slug)}
            className="cursor-pointer"
            aria-hidden="true"
          >
            <title>{a.label}</title>
            <circle
              cx={x}
              cy={y}
              r={10}
              className={active ? 'fill-foreground' : 'fill-card stroke-border'}
            />
            <text
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              className={active ? 'fill-background' : 'fill-muted-foreground'}
              fontSize={10}
              fontWeight={700}
            >
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
