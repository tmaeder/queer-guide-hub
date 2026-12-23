import { lazy, Suspense, useCallback, useState } from 'react';
import { Video } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useCallToken, type CallContextType } from '@/hooks/useCallToken';

const CallRoom = lazy(() => import('./CallRoom'));

interface CallButtonProps {
  contextType: CallContextType;
  contextId: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
}

/** Opens the group or trip video call. Render it only for members. */
export function CallButton({ contextType, contextId, variant = 'soft', size }: CallButtonProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { mutateAsync, isPending } = useCallToken();
  const [token, setToken] = useState<string | null>(null);
  const close = useCallback(() => setToken(null), []);

  const start = async () => {
    try {
      setToken(await mutateAsync({ contextType, contextId }));
    } catch {
      toast({
        title: t('calls.error', 'Could not start the call. Try again.'),
        variant: 'destructive',
      });
    }
  };

  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={start}
        loading={isPending}
        disabled={isPending}
      >
        <Video size={16} aria-hidden="true" />
        {t('calls.join', 'Video call')}
      </Button>
      <Dialog open={token !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent className="h-[90dvh] w-[95vw] max-w-6xl grid-rows-[auto_1fr] gap-2 p-2 sm:p-4">
          <DialogTitle className="sr-only">{t('calls.title', 'Video call')}</DialogTitle>
          <DialogDescription className="sr-only">
            {t('calls.description', 'Video call with the other members. Nothing is recorded.')}
          </DialogDescription>
          <div className="min-h-0 overflow-hidden rounded-container">
            {token && (
              <Suspense
                fallback={
                  <p className="p-4 text-sm text-muted-foreground">
                    {t('calls.loading', 'Connecting…')}
                  </p>
                }
              >
                <CallRoom authToken={token} onLeft={close} />
              </Suspense>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
