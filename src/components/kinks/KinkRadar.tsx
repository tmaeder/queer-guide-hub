import type { ComponentType } from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

export interface RadarSeries {
  name: string;
  /** 0-100, one per axis. */
  values: number[];
  /** Tailwind fill/stroke classes for the polygon. */
  className: string;
  /** Tailwind fill class for the vertex dots. */
  dotClassName: string;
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

const SIZE = 400;
const C = SIZE / 2;
const R = 180;
/** Chart inset inside the square box, in %; the margin holds the term chips. */
const INSET = 20;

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

/** SVG coordinate -> % of the square container. */
const pct = (v: number) => INSET + (v / SIZE) * (100 - 2 * INSET);

/**
 * Radar of 0-100 scores. Terms are HTML chips laid over the chart (icon + name),
 * so they keep their type size on small screens; each links to its glossary
 * entry and carries its description as a tooltip.
 */
export function KinkRadar({ axes, series, selected, onSelect }: KinkRadarProps) {
  const n = axes.length;
  if (n < 3) return null;
  const scale = radarScale(series);
  const rings = [0.25, 0.5, 0.75, 1].map((f) => Math.round(scale * f));

  return (
    <div className="relative mx-auto aspect-square w-full max-w-xl">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="absolute overflow-visible"
        style={{ inset: `${INSET}%` }}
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
                  className={`${s.dotClassName} stroke-card`}
                  strokeWidth={2}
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
            x={C + 5}
            y={C - (R * ring) / scale + 12}
            className="fill-muted-foreground"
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
        // Near the top and bottom, neighbouring chips sit almost on one row; pushing
        // them further out the more vertical the axis is keeps them from stacking.
        const push = (40 * Math.max(0, Math.abs(sin) - 0.6)) / 0.4;
        const [x, y] = point(i, n, scale, scale, R + 14 + push);
        // Chips grow away from the chart, so neighbours never cross the rings.
        // Only an axis pointing straight up/down centres its chip; any lean picks a side,
        // so the two axes either side of the bottom never stack on each other.
        const tx = cos > 0.05 ? '0%' : cos < -0.05 ? '-100%' : '-50%';
        const ty = sin > 0.25 ? '0%' : sin < -0.25 ? '-100%' : '-50%';
        const active = a.key === selected;
        const Icon = a.icon;
        const chip = (
          <>
            {Icon && (
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border border-track-ring text-track-ring ${a.disc ?? 'bg-muted'}`}
                aria-hidden="true"
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </span>
            )}
            {/* Phones show the disc only; the role list below names every disc. */}
            <span className="hidden leading-tight sm:inline">{a.label}</span>
          </>
        );
        const cls = `flex max-w-[9rem] items-center gap-1 rounded-full p-0.5 text-13 font-bold no-underline sm:pr-2 ${
          active ? 'bg-foreground text-background' : 'bg-card text-foreground shadow-soft'
        }`;
        return (
          <div
            key={a.key}
            className="absolute z-10"
            style={{ left: `${pct(x)}%`, top: `${pct(y)}%`, transform: `translate(${tx}, ${ty})` }}
          >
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
