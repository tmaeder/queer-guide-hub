import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Video } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { useCallSession } from '@/hooks/useCallSession';
import { useIncomingCall } from '@/hooks/useIncomingCall';
import { useJoinCall } from '@/hooks/useJoinCall';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';

/**
 * "Alex is calling" with Join / Decline, on whatever page the callee is on.
 * Join opens the conversation and the call; Decline removes the ring.
 * Hidden while the callee is already in a call.
 */
export function IncomingCallBanner() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { inCall } = useCallSession();
  const { ring, dismiss } = useIncomingCall(user?.id);
  const { join, isPending } = useJoinCall();
  const navigate = useLocalizedNavigate();

  if (!ring || inCall) return null;

  const accept = async () => {
    navigate(`/messages?conversation=${ring.conversation_id}`);
    if (await join('conversation', ring.conversation_id)) void dismiss(false);
  };

  return createPortal(
    // Not modal (the page stays usable), so a labelled region with a live
    // status line rather than a dialog.
    <section
      aria-label={t('calls.incoming', {
        name: ring.caller_name,
        defaultValue: '{{name}} is calling',
      })}
      className="fixed inset-x-2 top-[calc(var(--safe-top)+0.5rem)] z-50 mx-auto flex max-w-md items-center gap-4 rounded-container bg-card p-4 shadow-soft-lg"
    >
      <Video size={20} aria-hidden="true" />
      <p role="status" className="min-w-0 flex-1 truncate text-15 font-bold">
        {t('calls.incoming', { name: ring.caller_name, defaultValue: '{{name}} is calling' })}
      </p>
      <Button variant="soft" size="sm" onClick={() => void dismiss(true)}>
        {t('calls.decline', 'Decline')}
      </Button>
      <Button size="sm" onClick={() => void accept()} loading={isPending} disabled={isPending}>
        {t('calls.accept', 'Join')}
      </Button>
    </section>,
    document.body,
  );
}
