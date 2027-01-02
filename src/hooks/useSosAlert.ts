import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useMarkAlertRead } from '@/hooks/useInboxAlertActions';
import { fetchProfilesByUserIds } from '@/hooks/usePageFetchers';
import type { InboxItem } from '@/hooks/useInboxFeed';

export interface SosAlert {
  id: string;
  sender_id: string;
  created_at: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  location_deleted_at: string | null;
  senderName: string | null;
}

/**
 * One SOS. Null when it does not exist or was not sent to this member: the
 * database does not say which. Opening it marks the inbox alert as read.
 *
 * `latest` is the time of its latest news: those are read as well once shown.
 */
export function useSosAlert(alertId: string | undefined, latest?: string | null) {
  const { user } = useAuth();
  const markRead = useMarkAlertRead();
  const query = useQuery({
    queryKey: ['sos-alert', user?.id, alertId],
    enabled: !!user && !!alertId,
    queryFn: async (): Promise<SosAlert | null> => {
      const { data, error } = await supabase
        .from('sos_alerts')
        .select('id, sender_id, created_at, lat, lng, accuracy, location_deleted_at')
        .eq('id', alertId!)
        .maybeSingle();
      // 22P02: the address is not an id at all, so there is nothing to retry.
      if (error && error.code !== '22P02') throw error;
      if (!data) return null;
      const [sender] = await fetchProfilesByUserIds<{ display_name: string | null }>([
        data.sender_id,
      ]);
      return { ...data, senderName: sender?.display_name ?? null };
    },
  });

  const loadedId = query.data?.id;
  const userId = user?.id;
  const { mutate } = markRead;
  useEffect(() => {
    if (!loadedId || !userId) return;
    void supabase
      .from('notifications')
      .select('id')
      .eq('user_id', userId)
      .eq('type', 'sos')
      .eq('related_id', loadedId)
      .eq('read', false)
      .then(({ data }) =>
        data?.forEach((n) => mutate({ id: `notif_${n.id}`, unread: true } as InboxItem)),
      );
  }, [loadedId, userId, mutate, latest]);

  return query;
}
