import type { ComponentType } from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

export interface RadarSeries {
  name: string;
  /** 0-100, one per axis. */
  values: number[];
  /** Tailwind fill/stroke classes for the polygon. */
  className: string;
  dashed?: boolean;
}

export interface RadarAxis {
  key: string;
  label: string;
  icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  /** Shown as the native hover tooltip on the term. */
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

const W = 600;
const H = 440;
const CX = W / 2;
const CY = H / 2;
const R = 130;

function point(i: number, n: number, value: number) {
  const a = (Math.PI * 2 * i) / n - Math.PI / 2;
  const r = (R * value) / 100;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)] as const;
}

/**
 * Radar of 0-100 scores with each axis named at its tip (icon + term). Each
 * term links to its glossary entry and carries its description as a tooltip.
 */
export function KinkRadar({ axes, series, selected, onSelect }: KinkRadarProps) {
  const n = axes.length;
  if (n < 3) return null;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full max-w-xl"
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
        const active = a.key === selected;
        return (
          <line
            key={a.key}
            x1={CX}
            y1={CY}
            x2={x}
            y2={y}
            className={active ? 'stroke-foreground' : 'stroke-border'}
            strokeWidth={active ? 2 : 1}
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
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        const cos = Math.cos(angle);
        const [x, y] = point(i, n, 118);
        const anchor = cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle';
        // Icon sits on the axis tip side of the term.
        const iconX = anchor === 'start' ? x : anchor === 'end' ? x - 16 : x - 8;
        const textX = anchor === 'start' ? x + 20 : anchor === 'end' ? x - 20 : x;
        const textY = anchor === 'middle' ? (Math.sin(angle) < 0 ? y - 6 : y + 26) : y + 4;
        const iconY = anchor === 'middle' ? (Math.sin(angle) < 0 ? y - 26 : y) : y - 8;
        const active = a.key === selected;
        const Icon = a.icon;
        return (
          <g
            key={a.key}
            onMouseEnter={onSelect ? () => onSelect(a.key) : undefined}
            onMouseLeave={onSelect ? () => onSelect(null) : undefined}
          >
            {(() => {
              const body = (
                <>
                  <title>{a.description ? `${a.label}: ${a.description}` : a.label}</title>
                  {Icon && (
                    <svg x={iconX} y={iconY} width={16} height={16} overflow="visible">
                      <Icon
                        className={
                          active ? 'h-4 w-4 text-foreground' : 'h-4 w-4 text-muted-foreground'
                        }
                        aria-hidden
                      />
                    </svg>
                  )}
                  <text
                    x={textX}
                    y={textY}
                    textAnchor={anchor}
                    className={active ? 'fill-foreground' : 'fill-muted-foreground'}
                    fontSize={13}
                    fontWeight={active ? 700 : 500}
                    textDecoration={a.href ? 'underline' : undefined}
                  >
                    {a.label}
                  </text>
                </>
              );
              return a.href ? (
                <LocalizedLink
                  to={a.href}
                  onFocus={onSelect ? () => onSelect(a.key) : undefined}
                  onBlur={onSelect ? () => onSelect(null) : undefined}
                  aria-label={a.label}
                >
                  {body}
                </LocalizedLink>
              ) : (
                body
              );
            })()}
          </g>
        );
      })}
    </svg>
  );
}
