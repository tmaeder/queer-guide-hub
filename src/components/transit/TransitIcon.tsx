import type { SVGProps } from 'react';
import { displaySize, paper } from './iconKit';
import { FILLABLE_ICONS } from './iconFill';
import { useIconEntry } from './iconRegistry';
import type { TransitIconName } from './transitIconPaths';

interface TransitIconProps extends Omit<SVGProps<SVGSVGElement>, 'name' | 'color'> {
  name: TransitIconName;
  size?: number;
  /** Accessible label. Omit for decorative icons. */
  label?: string;
  /** Explicit ink for standalone artwork such as map markers. */
  color?: string;
  /** Outline treatment for the off state of a toggle. */
  hollow?: boolean;
}

const STROKE_WIDTH = 7.5;

export function TransitIcon({
  name,
  size = 24,
  label,
  color,
  hollow = false,
  ...rest
}: TransitIconProps) {
  const renderedSize = color ? size : displaySize(size);
  const stroke = {
    stroke: color || 'currentColor',
    strokeWidth: STROKE_WIDTH,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  const pride = name === 'pride' && !color && !hollow;
  const selected = !color && !hollow && FILLABLE_ICONS.has(name);
  // Drawing data comes from the registry, not iconDefs.ts: the full set with
  // its design metadata is not in the startup code (scripts/vite/icon-split.ts).
  const entry = useIconEntry(name);
  const [d, hex, fills] = entry ?? ['', 'currentColor'];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={renderedSize}
      height={renderedSize}
      {...rest}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {pride &&
        fills?.map(([band, fill, outline], index) => (
          <path
            key={index}
            d={band}
            fill={fill === 'T' ? hex : fill === 'P' ? paper : fill}
            {...(outline === 0 ? { stroke: 'none' } : stroke)}
          />
        ))}
      {!pride && entry && <path d={d} fill={selected ? hex : 'none'} {...stroke} />}
    </svg>
  );
}
