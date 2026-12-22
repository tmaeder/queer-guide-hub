import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface AdminPresence {
  userId: string;
  displayName: string;
  viewingId: string | null;
}

/**
 * Presence for /admin/feedback: tracks which admin has which submission
 * drawer open (viewingId) so other admins see an avatar cluster on that card.
 * (The feedback tables were never in the supabase_realtime publication, so the
 * postgres_changes listeners that used to live here received nothing; the
 * board relies on its own refetching.)
 */
export function useFeedbackRealtime(viewingId: string | null) {
  const { user } = useAuth();
  const [online, setOnline] = useState<AdminPresence[]>([]);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  useEffect(() => {
    let presenceChannel: ReturnType<typeof supabase.channel> | null = null;
    if (user) {
      presenceChannel = supabase.channel('admin-feedback-presence', {
        config: { presence: { key: user.id } },
      });
      presenceChannel
        .on('presence', { event: 'sync' }, () => {
          const state = presenceChannel!.presenceState();
          const members: AdminPresence[] = [];
          for (const presences of Object.values(state)) {
            for (const p of presences as unknown as Array<AdminPresence>) {
              members.push(p);
            }
          }
          setOnline(members);
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await presenceChannel!.track({
              userId: user.id,
              displayName: user.user_metadata?.display_name || user.email || 'Admin',
              viewingId,
            });
          }
        });
      channelRef.current = presenceChannel;
    }

    return () => {
      if (presenceChannel) supabase.removeChannel(presenceChannel);
      channelRef.current = null;
    };
    // viewingId changes are synced through track() below, not by resubscribing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Update tracked presence when the drawer opens / closes.
  useEffect(() => {
    const ch = channelRef.current;
    if (!ch || !user) return;
    ch.track({
      userId: user.id,
      displayName: user.user_metadata?.display_name || user.email || 'Admin',
      viewingId,
    }).catch(() => {
      /* presence track failure is non-fatal */
    });
  }, [viewingId, user]);

  return { online };
}
