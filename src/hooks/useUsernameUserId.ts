import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

/**
 * Resolves a @username (or a renamed handle inside its 90-day redirect window)
 * to a user id via resolve_username, which sees friends-only and private
 * profiles the way the basic profile card does. Null = unknown, or hidden by a block.
 */
export function useUsernameUserId(username: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['username-user-id', username?.toLowerCase()],
    queryFn: async () => {
      const { data, error } = await untypedRpc<string | null>('resolve_username', {
        p_username: username,
      });
      if (error) throw error;
      return data ?? null;
    },
    enabled: enabled && !!username,
    staleTime: 5 * 60_000,
  });
}
