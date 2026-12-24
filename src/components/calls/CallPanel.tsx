import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Maximize2 } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';

const CallRoom = lazy(() => import('./CallRoom'));

/**
 * The call as a floating panel, not a modal: the page underneath (the
 * conversation, the group, the trip) stays usable, so people talk in the
 * normal chat instead of a separate in-call chat. Leaving happens through the
 * call's own Leave button.
 *
 * Phones start full screen, like any phone call, and minimise to a
 * full-width strip at the top (over the site header, not the chat), which
 * leaves the conversation and its composer usable. Wider screens start as a
 * small panel bottom-right and expand to nearly full screen.
 */
export default function CallPanel({ token, onEnd }: { token: string; onEnd: () => void }) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [expanded, setExpanded] = useState(isMobile);
  const label = expanded
    ? t('calls.shrink', 'Make the call smaller')
    : t('calls.expand', 'Make the call bigger');

  return createPortal(
    <section
      aria-label={t('calls.title', 'Video call')}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden bg-card shadow-soft-lg',
        isMobile
          ? expanded
            ? 'inset-0 pb-[env(safe-area-inset-bottom)] pt-[var(--safe-top)]'
            : 'inset-x-0 top-0 h-[calc(40dvh+var(--safe-top))] rounded-b-panel pt-[var(--safe-top)]'
          : expanded
            ? 'inset-6 rounded-panel'
            : 'bottom-4 right-4 h-96 w-[28rem] rounded-panel',
      )}
    >
      <div className="flex items-center justify-end px-2 pt-1">
        <Button
          variant="ghost"
          size="sm"
          className="rounded-element p-0"
          style={{ height: 44, width: 44 }}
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
