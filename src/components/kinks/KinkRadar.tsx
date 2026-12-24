import type { ComponentType, CSSProperties } from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useIsMobile } from '@/hooks/use-mobile';

export interface RadarSeries {
  name: string;
  /** 0-100, one per axis. */
  values: number[];
  /** Tailwind fill/stroke classes for the polygon. */
  className: string;
  /** Tailwind fill class for the vertex dots. */
  dotClassName: string;
  /** Colour each dot by its axis' track instead (single-series view). */
  dotsByAxis?: boolean;
  dashed?: boolean;
}

export interface RadarAxis {
  key: string;
  label: string;
  icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  /** Track fill for the icon disc. */
  disc?: string;
  /** Native hover tooltip on the term. */
  description?: string;
  /** Glossary path; makes the term a link. */
  href?: string;
}

interface KinkRadarProps {
  axes: RadarAxis[];
  series: RadarSeries[];
  selected?: string | null;
  /** Hover/focus on a term (highlights that axis). */
  onSelect?: (key: string | null) => void;
}

/** Written out in full so Tailwind generates them (it cannot see derived class names). */
const DOT_FILL: Record<string, string> = {
  'bg-track-pink': 'fill-track-pink',
  'bg-track-blue': 'fill-track-blue',
  'bg-track-green': 'fill-track-green',
  'bg-track-yellow': 'fill-track-yellow',
};

const SIZE = 400;
const C = SIZE / 2;
const R = 180;

/** Outer ring = next 25 above the highest value, so a sparse list still has a readable shape. */
function radarScale(series: { values: number[] }[]): number {
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  return Math.min(100, Math.max(25, Math.ceil(max / 25) * 25));
}

function point(i: number, n: number, value: number, scale: number, radius = R) {
  const a = (Math.PI * 2 * i) / n - Math.PI / 2;
  const r = (radius * value) / scale;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
}

/**
 * Radar of 0-100 scores. Terms are HTML chips laid over the chart (icon + name),
 * so they keep their type size on small screens; each links to its glossary
 * entry and carries its description as a tooltip.
 */
export function KinkRadar({ axes, series, selected, onSelect }: KinkRadarProps) {
  const isMobile = useIsMobile();
  const n = axes.length;
  if (n < 3) return null;
  // Chart inset inside the square box, in %; the margin holds the term chips.
  // Phones set each chip along its spoke (see below), which needs radial room.
  const inset = isMobile ? 29 : 21;
  /** SVG coordinate -> % of the square container. */
  const pct = (v: number) => inset + (v / SIZE) * (100 - 2 * inset);
  // Ring labels sit between the first two spokes, where no chip or spoke is.
  const labelAngle = -Math.PI / 2 + Math.PI / n;
  const scale = radarScale(series);
  const rings = [0.25, 0.5, 0.75, 1].map((f) => Math.round(scale * f));

  return (
    <div className="relative mx-auto aspect-square w-full max-w-2xl">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="absolute overflow-visible"
        // An absolutely positioned <svg> is a replaced element: left/right alone do
        // not stretch it, so it needs an explicit size or it drifts off its chips.
        style={{
          left: `${inset}%`,
          top: `${inset}%`,
          width: `${100 - 2 * inset}%`,
          height: `${100 - 2 * inset}%`,
        }}
        role="img"
        aria-label={series.map((s) => s.name).join(', ')}
      >
        {[...rings].reverse().map((ring, idx) => (
          <polygon
            key={ring}
            points={axes.map((_, i) => point(i, n, ring, scale).join(',')).join(' ')}
            className={
              idx % 2 === 0 ? 'fill-muted stroke-foreground/20' : 'fill-card stroke-foreground/20'
            }
            strokeWidth={1}
          />
        ))}
        {axes.map((a, i) => {
          const [x, y] = point(i, n, scale, scale);
          const active = a.key === selected;
          return (
            <line
              key={a.key}
              x1={C}
              y1={C}
              x2={x}
              y2={y}
              className={active ? 'stroke-foreground' : 'stroke-foreground/15'}
              strokeWidth={active ? 2 : 1}
            />
          );
        })}
        {series.map((s) => (
          <g key={s.name}>
            <polygon
              points={s.values.map((v, i) => point(i, n, v, scale).join(',')).join(' ')}
              className={s.className}
              strokeWidth={3}
              strokeDasharray={s.dashed ? '7 5' : undefined}
              strokeLinejoin="round"
            />
            {s.values.map((v, i) => {
              if (v <= 0) return null;
              const [x, y] = point(i, n, v, scale);
              return (
                <circle
                  key={axes[i].key}
                  cx={x}
                  cy={y}
                  r={axes[i].key === selected ? 7 : 5}
                  className={
                    s.dotsByAxis && axes[i].disc
                      ? `${DOT_FILL[axes[i].disc] ?? s.dotClassName} stroke-track-ring`
                      : `${s.dotClassName} stroke-card`
                  }
                  strokeWidth={s.dotsByAxis ? 1.5 : 2}
                >
                  <title>{`${s.name} · ${axes[i].label}: ${v}%`}</title>
                </circle>
              );
            })}
          </g>
        ))}
        {rings.map((ring) => (
          <text
            key={`l${ring}`}
            x={C + ((R * ring) / scale) * Math.cos(labelAngle)}
            y={C + ((R * ring) / scale) * Math.sin(labelAngle)}
            textAnchor="middle"
            dominantBaseline="central"
            className="fill-muted-foreground stroke-card"
            strokeWidth={4}
            paintOrder="stroke"
            fontSize={11}
            fontWeight={700}
          >
            {ring}%
          </text>
        ))}
      </svg>

      {axes.map((a, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        let style: CSSProperties;
        if (isMobile) {
          // Phones: each chip lies along its own spoke, reading outward (the left half is
          // turned 180° so no term is upside down). Chips then only need radial room,
          // and neighbours are a full spoke apart, so 17 terms fit round a small chart.
          const [x, y] = point(i, n, scale, scale, R + 10);
          const right = cos >= -0.001;
          const deg = (angle * 180) / Math.PI + (right ? 0 : 180);
          style = {
            left: `${pct(x)}%`,
            top: `${pct(y)}%`,
            transform: `translate(${right ? '0' : '-100%'}, -50%) rotate(${deg}deg)`,
            transformOrigin: right ? '0 50%' : '100% 50%',
          };
        } else {
          // Near the top and bottom, neighbouring chips sit almost on one row; pushing
          // them further out the more vertical the axis is keeps them from stacking.
          const push = (40 * Math.max(0, Math.abs(sin) - 0.6)) / 0.4;
          const [x, y] = point(i, n, scale, scale, R + 14 + push);
          // Chips grow away from the chart. Only an axis pointing straight up/down
          // centres its chip; any lean picks a side, so bottom neighbours never stack.
          const tx = cos > 0.05 ? '0%' : cos < -0.05 ? '-100%' : '-50%';
          const ty = sin > 0.25 ? '0%' : sin < -0.25 ? '-100%' : '-50%';
          style = { left: `${pct(x)}%`, top: `${pct(y)}%`, transform: `translate(${tx}, ${ty})` };
        }
        const active = a.key === selected;
        const Icon = a.icon;
        const chip = (
          <>
            {Icon && (
              <span
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border border-track-ring text-track-ring sm:h-6 sm:w-6 ${a.disc ?? 'bg-muted'}`}
                aria-hidden="true"
              >
                <Icon className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden />
              </span>
            )}
            <span className="leading-tight">{a.label}</span>
          </>
        );
        // On the left half of a phone the chip is turned round, so its icon goes last
        // to stay next to the chart.
        const flip =
          isMobile && cos < -0.001 ? 'flex-row-reverse pl-1.5 pr-0.5' : 'pl-0.5 pr-1.5 sm:pr-2';
        const cls = `flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 text-2xs font-bold no-underline sm:max-w-[9rem] sm:whitespace-normal sm:text-13 ${flip} ${
          active ? 'bg-foreground text-background' : 'bg-card text-foreground hover:bg-muted'
        }`;
        return (
          <div key={a.key} className="absolute z-10" style={style}>
            {a.href ? (
              <LocalizedLink
                to={a.href}
                title={a.description ? `${a.label}: ${a.description}` : a.label}
                aria-label={a.label}
                className={cls}
                onMouseEnter={onSelect ? () => onSelect(a.key) : undefined}
                onMouseLeave={onSelect ? () => onSelect(null) : undefined}
                onFocus={onSelect ? () => onSelect(a.key) : undefined}
                onBlur={onSelect ? () => onSelect(null) : undefined}
              >
                {chip}
              </LocalizedLink>
            ) : (
              <span className={cls} title={a.description}>
                {chip}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
