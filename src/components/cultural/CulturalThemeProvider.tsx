import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { CulturalTheme } from '@/types/cultural';
import { Button } from '@/components/ui/button';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { cn } from '@/lib/utils';

type CulturalStyle = CSSProperties & {
  '--cultural-surface'?: string;
  '--cultural-surface-strong'?: string;
  '--cultural-selection'?: string;
  '--cultural-selection-text'?: string;
  '--cultural-focus'?: string;
};

export function CulturalThemeProvider({
  name,
  theme,
  children,
  className,
}: {
  name: string;
  theme: CulturalTheme | null;
  children: ReactNode;
  className?: string;
}) {
  const [enabled, setEnabled] = useState(true);
  const style = useMemo<CulturalStyle | undefined>(() => {
    if (!enabled || !theme) return undefined;
    return {
      '--cultural-surface': theme.surface,
      '--cultural-surface-strong': theme.surfaceStrong,
      '--cultural-selection': theme.selection,
      '--cultural-selection-text': theme.selectionText,
      '--cultural-focus': theme.focus,
      backgroundColor: theme.surface,
    };
  }, [enabled, theme]);

  if (!theme) return <>{children}</>;

  return (
    <div
      className={cn('min-h-full transition-colors motion-reduce:transition-none', className)}
      style={style}
    >
      <div className="mx-auto flex max-w-page items-center justify-between gap-4 px-4 py-2 text-2xs sm:px-6 md:px-8">
        <span className="inline-flex items-center gap-2 font-bold">
          <TransitIcon name="route" size={18} />
          Cultural route: {name}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setEnabled((value) => !value)}>
          {enabled ? 'Use standard theme' : 'Restore cultural theme'}
        </Button>
      </div>
      {children}
    </div>
  );
}
