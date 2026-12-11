import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export interface UserFriend {
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

/**
 * Friends shown on a member's profile. The get_user_friends RPC returns an
 * empty list unless the viewer may see the member's friends and the member
 * chose to list them, and leaves out friends who keep their own connections
 * private.
 */
export function useUserFriends(userId?: string, enabled = true) {
  const { data = [], isLoading } = useQuery({
    queryKey: ['user-friends-public', userId],
    queryFn: async () => {
      const { data: rows, error } = await untypedRpc<UserFriend[]>('get_user_friends', {
        p_user_id: userId,
      });
      if (error) throw error;
      return rows ?? [];
    },
    enabled: !!userId && enabled,
    staleTime: 60_000,
  });
  return { friends: data, isLoading };
}
