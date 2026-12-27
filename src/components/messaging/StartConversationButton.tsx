import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, type ButtonProps } from '@/components/ui/button';
import { MessageCircle } from '@/components/icons';
import { useMessaging } from '@/hooks/useMessaging';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';

interface StartConversationButtonProps {
  userId: string;
  userName?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  /** Icon-only round button (dense cards). The name becomes its accessible label. */
  iconOnly?: boolean;
  /** Visible text; defaults to the translated "Message". */
  label?: string;
  /** With iconOnly: a 32px paper disc inside the 44px target, for use over a
   *  photo (the People tile's corner, beside the dating like heart). */
  disc?: boolean;
}

export const StartConversationButton = ({
  userId,
  userName,
  variant = 'outline',
  size = 'sm',
  iconOnly = false,
  label,
  disc = false,
}: StartConversationButtonProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { startConversation } = useMessaging();
  const { toast } = useToast();
  const navigate = useLocalizedNavigate();
  const [loading, setLoading] = useState(false);

  const handleStartConversation = async () => {
    if (!user || userId === user.id) return;

    setLoading(true);
    try {
      const conversationId = await startConversation(userId);

      if (conversationId) {
        // Navigate to messages page with the conversation selected
        navigate(`/messages?conversation=${conversationId}`);
      }
    } catch (_error) {
      toast({
        title: 'Error',
        description: 'Failed to start conversation. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  // Don't show button for own profile
  if (!user || userId === user.id) {
    return null;
  }

  const text = label ?? t('people.onlineFriends.message', 'Message');
  const accessibleName = userName
    ? t('people.onlineFriends.messageName', 'Message {{name}}', { name: userName })
    : text;

  if (iconOnly) {
    return (
      <Button
        variant={disc ? 'ghost' : variant}
        size="icon"
        className={disc ? 'rounded-full hover:bg-transparent' : 'rounded-full'}
        onClick={handleStartConversation}
        disabled={loading}
        aria-label={accessibleName}
        title={accessibleName}
      >
        {disc ? (
          <span className="flex size-8 items-center justify-center rounded-full bg-card/90 shadow-soft">
            <MessageCircle size={16} aria-hidden />
          </span>
        ) : (
          <MessageCircle size={18} aria-hidden />
        )}
      </Button>
    );
  }

  return (
    <Button
      variant={variant}
      size={size}
      onClick={handleStartConversation}
      disabled={loading}
      aria-busy={loading}
    >
      <MessageCircle size={16} className="mr-2" />
      {text}
    </Button>
  );
};
