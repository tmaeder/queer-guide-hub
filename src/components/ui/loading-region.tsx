import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLoaderDelay } from '@/components/transit/useLoaderDelay';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface LoadingRegionProps {
  children: ReactNode;
  label?: string;
  className?: string;
  slowMessage?: string;
  onRetry?: () => void;
}

/** Shared by public and admin loaders. Reserve the layout for fast requests,
 * reveal after 400ms, and replace indefinite animation with useful copy at 8s. */
export function LoadingRegion({
  children,
  label,
  className,
  slowMessage,
  onRetry,
}: LoadingRegionProps) {
  const { t } = useTranslation();
  const { visible, slow } = useLoaderDelay(true);
  const accessibleLabel = label ?? t('common.loading', 'Loading');
  const message = slowMessage ?? t('common.loadingSlow', 'This is taking longer than expected.');
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={accessibleLabel}
      data-slot="loading-region"
      data-loading-phase={slow ? 'slow' : visible ? 'loading' : 'pending'}
      className={cn('relative min-w-0', slow && 'min-h-40', className)}
    >
      {!slow && <span className="sr-only">{accessibleLabel}</span>}
      <div
        aria-hidden="true"
        data-loading-visuals
        className={cn('contents', (!visible || slow) && 'invisible')}
      >
        {children}
      </div>
      {slow && (
        <div className="absolute inset-x-0 top-0 flex min-h-40 flex-col items-center justify-center gap-4 px-4 py-6 text-center">
          <p className="m-0 max-w-sm text-15 leading-relaxed text-muted-foreground">{message}</p>
          {onRetry && (
            <Button variant="outline" onClick={onRetry}>
              {t('common.retry', 'Retry')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
