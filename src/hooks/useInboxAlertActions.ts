import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import type { InboxItem } from '@/hooks/useInboxFeed';

/** The one safety-class alert: never deleted, singly or in bulk (enforced in
 *  the delete RPCs as well). */
export const SAFETY_ALERT_SUBTYPES = new Set(['sos']);

/** Alert ids with per-item read state (`mark_inbox_alert_read`). Likes and
 *  comments share one per-member "seen" timestamp instead. */
const READABLE_PREFIXES = ['notif_', 'group_'];
/** Alert ids `delete_inbox_alert` accepts. */
const DELETABLE_PREFIXES = ['notif_', 'group_', 'like_', 'comment_'];

/** A read, non-safety alert: the only kind the server lets a member delete. */
export function canDeleteAlert(item: InboxItem): boolean {
  return (
    item.kind === 'notification' &&
    !item.unread &&
    !SAFETY_ALERT_SUBTYPES.has(item.subtype) &&
    DELETABLE_PREFIXES.some((p) => item.id.startsWith(p))
  );
}

function useInvalidateInbox() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['inbox-feed', user?.id] });
    void queryClient.invalidateQueries({ queryKey: ['inbox-unread', user?.id] });
  };
}

/** Opening an alert marks it read. No-op for already-read or derived items. */
export function useMarkAlertRead() {
  const invalidate = useInvalidateInbox();
  return useMutation({
    mutationFn: async (item: InboxItem) => {
      if (!item.unread || !READABLE_PREFIXES.some((p) => item.id.startsWith(p))) return false;
      const { error } = await untypedRpc('mark_inbox_alert_read', { p_item: item.id });
      if (error) throw error;
      return true;
    },
    onSuccess: (changed) => {
      if (changed) invalidate();
    },
    onError: (error) => console.error('mark_inbox_alert_read failed', error),
  });
}

/** Delete (or, for likes/comments, hide) one read alert. */
export function useDeleteAlert() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateInbox();
  return useMutation({
    mutationFn: async (item: InboxItem) => {
      const { error } = await untypedRpc('delete_inbox_alert', { p_item: item.id });
      if (error) throw error;
    },
    onMutate: (item) => {
      // Drop the row from every loaded lens right away.
      queryClient.setQueriesData<InfiniteData<InboxItem[]>>(
        { queryKey: ['inbox-feed', user?.id] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => page.filter((i) => i.id !== item.id)),
          },
      );
    },
    onSettled: invalidate,
  });
}

/** Delete every read alert (except `sos`). Resolves to the number removed. */
export function useDeleteReadAlerts() {
  const invalidate = useInvalidateInbox();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await untypedRpc<number>('delete_read_alerts');
      if (error) throw error;
      return data ?? 0;
    },
    onSettled: invalidate,
  });
}
