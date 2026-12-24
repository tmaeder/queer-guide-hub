import { useTranslation } from 'react-i18next';
import { useToast } from '@/hooks/use-toast';
import { useCallSession } from '@/hooks/useCallSession';
import { CallJoinError, useCallToken, type CallContextType } from '@/hooks/useCallToken';

/** Join a group, trip or 1:1 call and open the call panel; explains refusals. */
export function useJoinCall() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { startCall } = useCallSession();
  const { mutateAsync, isPending } = useCallToken();

  const join = async (contextType: CallContextType, contextId: string): Promise<boolean> => {
    try {
      startCall(await mutateAsync({ contextType, contextId }));
      return true;
    } catch (err) {
      const code = err instanceof CallJoinError ? err.code : 'unavailable';
      toast({
        title:
          code === 'call_full'
            ? t('calls.full', 'This call is full (8 people).')
            : code === 'rate_limited'
              ? t('calls.rateLimited', 'Too many calls started. Try again in a few minutes.')
              : t('calls.error', 'Could not start the call. Try again.'),
        variant: 'destructive',
      });
      return false;
    }
  };

  return { join, isPending };
}
