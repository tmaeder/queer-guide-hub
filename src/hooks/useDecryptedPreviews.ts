import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { decryptPreviews, onTrustChange } from '@/lib/e2ee/session';
import type { InboxItem } from '@/hooks/useInboxFeed';

/** Text chats whose preview the server could not fill (encrypted rows reach it blank). */
const needsDecrypt = (i: InboxItem) =>
  i.kind === 'chat' &&
  !i.preview &&
  i.last_sender_is_me !== null &&
  (i.last_message_subtype ?? 'text') === 'text';

/**
 * Inbox items with encrypted last messages decrypted in the browser. The
 * query key carries each item's timestamp, so a new message re-decrypts;
 * a key change re-decrypts too.
 */
export function useDecryptedPreviews(items: InboxItem[]): InboxItem[] {
  const { user } = useAuth();
  const pending = useMemo(() => items.filter(needsDecrypt), [items]);
  const queryClient = useQueryClient();
  // A key that arrives later (this browser's first device, a wrap shared by
  // another device) must unlock the rail too, not only the open thread.
  useEffect(
    () =>
      onTrustChange(
        () => void queryClient.invalidateQueries({ queryKey: ['inbox-decrypted-previews'] }),
      ),
    [queryClient],
  );
  const { data } = useQuery({
    queryKey: ['inbox-decrypted-previews', user?.id, pending.map((i) => `${i.id}@${i.ts}`)],
    enabled: !!user && pending.length > 0,
    staleTime: Infinity,
    queryFn: () =>
      decryptPreviews(
        user!.id,
        pending.map((i) => i.id.replace('conv_', '')),
      ),
  });
  return useMemo(() => {
    if (!data) return items;
    return items.map((i) => {
      const text = needsDecrypt(i) ? data[i.id.replace('conv_', '')] : undefined;
      return text ? { ...i, preview: text } : i;
    });
  }, [items, data]);
}
