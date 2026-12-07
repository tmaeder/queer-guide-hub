import * as React from 'react';
// Primitives re-exported unchanged are imported BY NAME rather than aliased off
// the namespace (`const Popover = PopoverPrimitive.Root`) — see the note in
// accordion.tsx. Same value either way; only this form keeps fast refresh.
import {
  Root as Popover,
  Trigger as PopoverTrigger,
  Anchor as PopoverAnchor,
} from '@radix-ui/react-popover';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/lib/utils';

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = 'center', sideOffset = 4, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn(
        'z-50 w-72 rounded-container bg-surface-container-highest/95 shadow-soft-lg backdrop-blur-md p-4 text-popover-foreground outline-none motion-surface',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { Popover, PopoverTrigger, PopoverAnchor, PopoverContent };
