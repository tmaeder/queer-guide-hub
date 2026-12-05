import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { blockUserAs, relationshipsQueryKey } from '@/hooks/useUserRelationships';

export function useProfileDisplay(userId: string | undefined) {
  return useQuery({
    queryKey: ['profile-display', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data } = await supabase
        .from('profiles')
        .select('display_name, avatar_url')
        .eq('user_id', userId!)
        .maybeSingle();
      return data as { display_name: string | null; avatar_url: string | null } | null;
    },
  });
}

export function useSendFriendRequest() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: relationshipsQueryKey(user?.id) }),
    mutationFn: async (targetUserId: string) => {
      if (!user) throw new Error('not signed in');
      const { error } = await supabase.from('user_relationships').insert({
        user_id: user.id,
        target_user_id: targetUserId,
        relationship_type: 'friend',
        status: 'pending',
      });
      if (error) throw error;
    },
  });
}

export function useBlockUser() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: relationshipsQueryKey(user?.id) }),
    mutationFn: async (targetUserId: string) => {
      if (!user) throw new Error('not signed in');
      const { error } = await blockUserAs(user.id, targetUserId);
      if (error) throw error;
    },
  });
}
