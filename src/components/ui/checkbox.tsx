import * as React from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from '@/components/icons';
import { cn } from '@/lib/utils';

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      // min-h-0 beats the global 44px tap-target min-height (index.css), which
      // otherwise stretches this 16px box into a vertical pill. Tap-target size
      // must come from the surrounding label row, not the box itself.
      //
      // A deep tonal well replaces the old one-pixel frame. Checked prints in
      // the pink track; the glyph and fill both communicate the state.
      // `--spot` / `--ink-pink` were the
      // PASTE-UP alias names for that same colour and are gone; the token is
      // `--track-pink`, and type on any track fill is `--track-ring` (see
      // TRACK_TEXT in routeBulletMap) because a track fill is identity and does
      // not flip with the mode, so the mark on it must not either. The mark
      // reads 8.31:1 on pink. The two states differ by fill AND by the glyph,
      // so colour is never the only cue (WCAG 1.4.1).
      'peer h-4 w-4 min-h-0 min-w-0 shrink-0 rounded-badge border border-input bg-surface-dim shadow-soft disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-track-ring data-[state=checked]:bg-track-pink data-[state=checked]:text-track-ring',
      className,
    )}
    {...props}
  >
    {/* The glyph is sized by the stylesheet (h-full), never by an h-4 class:
        the icon kit reads h-4 as 16px and bumps it to 22px (displaySize), which
        overflowed the 14px inner box and pushed the tick off-centre. */}
    <CheckboxPrimitive.Indicator
      className={cn('flex h-full w-full items-center justify-center text-current')}
    >
      {props.checked === 'indeterminate' ? (
        <Minus className="h-full w-full" />
      ) : (
        <Check className="h-full w-full" />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
