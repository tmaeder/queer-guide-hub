import * as React from 'react';
import { createPortal } from 'react-dom';
import { X } from '@/components/icons';
import { cn } from '@/lib/utils';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { durationMs } from '@/lib/animation';

const SheetContext = React.createContext<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>({ open: false, onOpenChange: () => {} });

/**
 * Wires `SheetTitle` to `SheetContent`'s `aria-labelledby`.
 *
 * This Sheet is hand-rolled (createPortal + context), NOT Radix — so unlike
 * `DialogTitle`, which wraps `DialogPrimitive.Title` and gets the association for
 * free, `SheetTitle` was a bare id-less `<h2>`. `SheetContent` declares
 * `role="dialog"` and `aria-modal="true"` with no name, which is an axe
 * `aria-dialog-name` violation (serious) — and it applied to all 32 sheets in the
 * app, including the 25 whose authors HAD added a `SheetTitle` and reasonably
 * believed that named the dialog.
 *
 * The title registers itself rather than `SheetContent` assuming one exists:
 * pointing `aria-labelledby` at an id that never renders is worse than omitting
 * it, because assistive tech then resolves the name to nothing while the
 * attribute looks satisfied. A caller with no visible heading passes `aria-label`
 * instead, which still wins because it is spread onto the dialog element.
 */
const SheetTitleContext = React.createContext<{
  titleId: string;
  registerTitle: () => void;
} | null>(null);

function Sheet({
  children,
  open: controlledOpen,
  onOpenChange,
}: {
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const handleOpenChange = (newOpen: boolean) => {
    if (!isControlled) setInternalOpen(newOpen);
    onOpenChange?.(newOpen);
  };
  return (
    <SheetContext.Provider value={{ open, onOpenChange: handleOpenChange }}>
      {children}
    </SheetContext.Provider>
  );
}

const SheetTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean }
>(({ children, asChild, onClick, ...props }, ref) => {
  const { onOpenChange } = React.useContext(SheetContext);
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    onOpenChange(true);
    onClick?.(e);
  };
  if (asChild && React.isValidElement(children))
    return React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      onClick: handleClick,
      ref,
    });
  return (
    <button ref={ref} onClick={handleClick} type="button" {...props}>
      {children}
    </button>
  );
});
SheetTrigger.displayName = 'SheetTrigger';

const SheetClose = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean }
>(({ children, asChild, onClick, ...props }, ref) => {
  const { onOpenChange } = React.useContext(SheetContext);
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    onOpenChange(false);
    onClick?.(e);
  };
  if (asChild && React.isValidElement(children))
    return React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      onClick: handleClick,
      ref,
    });
  return (
    <button ref={ref} onClick={handleClick} type="button" {...props}>
      {children}
    </button>
  );
});
SheetClose.displayName = 'SheetClose';

const SheetPortal = ({ children }: { children: React.ReactNode }) => <>{children}</>;
const SheetOverlay = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  () => null,
);
SheetOverlay.displayName = 'SheetOverlay';

type SheetSide = 'top' | 'bottom' | 'left' | 'right';

interface SheetContentProps extends React.HTMLAttributes<HTMLDivElement> {
  side?: SheetSide;
}

// Edges, not padding: many callers pass their own `p-*`, which would drop a
// safe-area padding and put the close button back under the iOS status bar.
const sideClasses: Record<SheetSide, string> = {
  right: 'bottom-0 right-0 top-[var(--safe-top)] w-full sm:w-[400px]',
  left: 'bottom-0 left-0 top-[var(--safe-top)] w-full sm:w-[400px]',
  top: 'inset-x-0 top-[var(--safe-top)] w-full',
  bottom: 'inset-x-0 bottom-0 max-h-[calc(100dvh-var(--safe-top)-1rem)] w-full',
};

const SheetContent = React.forwardRef<HTMLDivElement, SheetContentProps>(
  ({ className, children, side = 'right', ...props }, ref) => {
    const { open, onOpenChange } = React.useContext(SheetContext);
    const reduced = useReducedMotion();
    const [present, setPresent] = React.useState(open);
    if (open && !present) setPresent(true);
    React.useEffect(() => {
      if (open) return;
      const timer = setTimeout(() => setPresent(false), reduced ? 0 : durationMs.instant);
      return () => clearTimeout(timer);
    }, [open, reduced]);
    const titleId = React.useId();
    const [hasTitle, setHasTitle] = React.useState(false);
    const registerTitle = React.useCallback(() => setHasTitle(true), []);
    const titleCtx = React.useMemo(() => ({ titleId, registerTitle }), [titleId, registerTitle]);

    React.useEffect(() => {
      if (!open && !present) return;
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onOpenChange(false);
      };
      document.addEventListener('keydown', handleKey);
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.removeEventListener('keydown', handleKey);
        document.body.style.overflow = prev;
      };
    }, [open, present, onOpenChange]);

    const dialogRefCallback = React.useCallback(
      (node: HTMLDivElement | null) => {
        if (typeof ref === 'function') ref(node);
        else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
        if (!node) return;
        requestAnimationFrame(() => {
          const focusable = node.querySelector<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
          );
          (focusable || node).focus();
        });
      },
      [ref],
    );

    if (!open && !present) return null;
    if (typeof document === 'undefined') return null;

    return createPortal(
      <div className="fixed inset-0 z-50">
        <div
          className="motion-surface motion-overlay fixed inset-0 bg-black/60 backdrop-blur-sm"
          data-state={open ? 'open' : 'closed'}
          onClick={() => onOpenChange(false)}
          aria-hidden="true"
        />
        <div
          ref={dialogRefCallback}
          role="dialog"
          aria-modal="true"
          // Only when a SheetTitle actually rendered — see SheetTitleContext.
          // An explicit aria-label from the caller still wins via {...props}.
          aria-labelledby={hasTitle ? titleId : undefined}
          tabIndex={-1}
          data-state={open ? 'open' : 'closed'}
          data-side={side}
          className={cn(
            'motion-surface motion-sheet fixed bg-surface-container-highest p-6 overflow-auto',
            'rounded-panel',
            sideClasses[side],
            className,
          )}
          {...props}
        >
          <SheetTitleContext.Provider value={titleCtx}>{children}</SheetTitleContext.Provider>
          <button
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            // `end-3`, not `right-3`: under `dir="rtl"` a physical offset puts
            // the close button on the wrong side of every sheet in the app.
            // A logical property is a strict improvement here and changes
            // nothing in LTR. (The `aria-label` above is still hardcoded
            // English — translating it is a cross-cutting change across all 31
            // sheets and is deliberately out of this pass.)
            className="absolute end-3 top-3 inline-flex h-8 w-8 min-h-11 min-w-11 items-center justify-center rounded-element text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>,
      document.body,
    );
  },
);
SheetContent.displayName = 'SheetContent';

const SheetHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('flex flex-col gap-2', className)} {...props}>
      {children}
    </div>
  ),
);
SheetHeader.displayName = 'SheetHeader';

const SheetFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('flex justify-end gap-2 pt-4', className)} {...props}>
      {children}
    </div>
  ),
);
SheetFooter.displayName = 'SheetFooter';

const SheetTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, children, id, ...props }, ref) => {
    const ctx = React.useContext(SheetTitleContext);
    React.useEffect(() => {
      ctx?.registerTitle();
    }, [ctx]);
    return (
      <h2
        ref={ref}
        // A caller-supplied id wins; otherwise take the one SheetContent is
        // pointing aria-labelledby at.
        id={id ?? ctx?.titleId}
        className={cn('text-lg font-semibold leading-tight', className)}
        {...props}
      >
        {children}
      </h2>
    );
  },
);
SheetTitle.displayName = 'SheetTitle';

const SheetDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, children, ...props }, ref) => (
  <p ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props}>
    {children}
  </p>
));
SheetDescription.displayName = 'SheetDescription';

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
