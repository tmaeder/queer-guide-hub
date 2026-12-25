import type { ReactNode } from 'react';
import { ChevronDown } from '@/components/icons';
import type { NavIcon } from '@/config/navigation';

interface InlineSelectProps {
  icon: NavIcon;
  /** Accessible name of the native select. */
  label: string;
  value: string;
  /** What the closed control shows; it sets the control's width. */
  display: string;
  onChange: (value: string) => void;
  /** The <option> elements. */
  children: ReactNode;
}

/**
 * A native select that is only as wide as its current value. Browsers size a
 * select to its LONGEST option, so "CHF" reserved room for the widest currency
 * and pushed the footer's settings onto a second line. The real select lies
 * transparent over the visible label and keeps every native behaviour.
 */
export function InlineSelect({
  icon: Icon,
  label,
  value,
  display,
  onChange,
  children,
}: InlineSelectProps) {
  return (
    <div className="relative inline-flex min-h-11 items-center gap-1.5 rounded-element px-1 text-13 focus-within:ring-2 focus-within:ring-ring">
      <Icon size={16} className="shrink-0 max-[359px]:hidden" aria-hidden="true" />
      <span aria-hidden="true" className="whitespace-nowrap">
        {display}
      </span>
      <ChevronDown size={14} className="shrink-0 opacity-50" aria-hidden="true" />
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
      >
        {children}
      </select>
    </div>
  );
}
