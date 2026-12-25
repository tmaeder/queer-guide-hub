import { Video } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Button, type ButtonProps } from '@/components/ui/button';
import { useCallStatus, type CallContextType } from '@/hooks/useCallToken';
import { useJoinCall } from '@/hooks/useJoinCall';

interface CallButtonProps {
  contextType: CallContextType;
  contextId: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  /** Icon-only button, for dense headers like the chat header. */
  iconOnly?: boolean;
}

/**
 * Starts or joins a group, trip or 1:1 video call. Render it only for members.
 * While a call is running it says so ("Join call · 2") so members know.
 */
export function CallButton({
  contextType,
  contextId,
  variant = 'soft',
  size,
  iconOnly = false,
}: CallButtonProps) {
  const { t } = useTranslation();
  const { join, isPending } = useJoinCall();
  const { data: inCall = 0 } = useCallStatus(contextType, contextId);
  const live = inCall > 0;
  const label = live
    ? t('calls.joinLive', { count: inCall, defaultValue: 'Join call · {{count}} in it' })
    : t('calls.join', 'Video call');
  const start = () => void join(contextType, contextId);

  if (iconOnly) {
    return (
      <Button
        variant={live ? 'default' : variant}
        size="sm"
        className="relative rounded-element p-0"
        style={{ height: 36, width: 36 }}
        onClick={start}
        disabled={isPending}
        aria-label={label}
        title={label}
      >
        <Video size={16} aria-hidden="true" />
        {live && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-foreground bg-background px-1 text-3xs font-bold text-foreground"
          >
            {inCall}
          </span>
        )}
      </Button>
    );
  }

  return (
    <Button
      variant={live ? 'default' : variant}
      size={size}
      onClick={start}
      loading={isPending}
      disabled={isPending}
    >
      <Video size={16} aria-hidden="true" />
      {label}
    </Button>
  );
}
