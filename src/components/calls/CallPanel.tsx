import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Maximize2 } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const CallRoom = lazy(() => import('./CallRoom'));

/**
 * The call as a floating panel, not a modal: the page underneath (the
 * conversation, the group, the trip) stays usable, so people talk in the
 * normal chat instead of a separate in-call chat. Small by default, docked
 * top-right on phones (clear of the chat composer) and bottom-right on wider
 * screens; one button expands it. Leaving happens through the call's own
 * Leave button.
 */
export default function CallPanel({ token, onEnd }: { token: string; onEnd: () => void }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const label = expanded
    ? t('calls.shrink', 'Make the call smaller')
    : t('calls.expand', 'Make the call bigger');

  return createPortal(
    <section
      aria-label={t('calls.title', 'Video call')}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden rounded-panel bg-card shadow-soft-lg',
        expanded
          ? 'inset-2 sm:inset-6'
          : 'right-2 top-16 h-[42dvh] w-[min(22rem,calc(100vw-1rem))] md:bottom-4 md:right-4 md:top-auto md:h-96 md:w-[28rem]',
      )}
    >
      <div className="flex items-center justify-end px-2 pt-1">
        <Button
          variant="ghost"
          size="sm"
          className="rounded-element p-0"
          style={{ height: 32, width: 32 }}
          onClick={() => setExpanded((v) => !v)}
          aria-label={label}
          title={label}
        >
          {expanded ? (
            <ChevronDown size={16} aria-hidden="true" />
          ) : (
            <Maximize2 size={16} aria-hidden="true" />
          )}
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <Suspense
          fallback={
            <p className="p-4 text-sm text-muted-foreground">{t('calls.loading', 'Connecting…')}</p>
          }
        >
          <CallRoom authToken={token} onLeft={onEnd} />
        </Suspense>
      </div>
    </section>,
    document.body,
  );
}
