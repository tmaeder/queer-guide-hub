import { useCallback, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { BLOCKED_MESSAGE, isMessagingBlockedError } from '@/lib/messagingBlocked';

/**
 * Open (or reuse) a direct conversation with one member and return its id.
 *
 * A lightweight alternative to `useMessaging().startConversation` for places
 * that only need the conversation id — `useMessaging` loads and subscribes to
 * the whole inbox, which an online-friends strip in the header must not do on
 * every page.
 */
export function useStartDirectConversation() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);

  const start = useCallback(
    async (otherUserId: string): Promise<string | null> => {
      if (!user || otherUserId === user.id) return null;
      setPendingId(otherUserId);
      try {
        const { data, error } = await supabase.rpc('get_or_create_direct_conversation', {
          user1_id: user.id,
          user2_id: otherUserId,
        });
        if (error) throw error;
        return (data as string | null) ?? null;
      } catch (error) {
        toast({
          title: 'Error',
          description: isMessagingBlockedError(error)
            ? BLOCKED_MESSAGE
            : 'Failed to start conversation',
          variant: 'destructive',
        });
        return null;
      } finally {
        setPendingId(null);
      }
    },
    [user, toast],
  );

  return { start, pendingId };
}
