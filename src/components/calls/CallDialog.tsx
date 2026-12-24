import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const CallRoom = lazy(() => import('./CallRoom'));

/** The call window. Open while `token` is set. */
export function CallDialog({ token, onClose }: { token: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={token !== null} onOpenChange={(open) => !open && onClose()}>
      {/* A flex column, not the dialog's default grid: the call needs a box
          with a definite height to fill. pt-12 keeps the dialog's close
          button clear of the call header. */}
      <DialogContent className="flex h-[90dvh] w-[95vw] max-w-6xl flex-col gap-0 p-2 pt-12 sm:p-4 sm:pt-12">
        <DialogTitle className="sr-only">{t('calls.title', 'Video call')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('calls.description', 'Video call with the other members. Nothing is recorded.')}
        </DialogDescription>
        <div className="min-h-0 flex-1 overflow-hidden rounded-container">
          {token && (
            <Suspense
              fallback={
                <p className="p-4 text-sm text-muted-foreground">
                  {t('calls.loading', 'Connecting…')}
                </p>
              }
            >
              <CallRoom authToken={token} onLeft={onClose} />
            </Suspense>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
