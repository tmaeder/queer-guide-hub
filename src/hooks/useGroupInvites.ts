import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { invalidateGroupQueries } from '@/lib/socialInteractionCache';

export interface ResolvedInvite {
  inviteId: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  group: {
    id: string;
    name: string;
    description: string | null;
    imageUrl: string | null;
    isPrivate: boolean;
    memberCount: number;
  };
  invitedBy: { displayName: string | null; avatarUrl: string | null };
  alreadyMember: boolean;
}

export function inviteUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://queer.guide';
  return `${origin}/meet/groups/invite/${token}`;
}

/** Invite friends to a group + create shareable links + accept by token. */
export function useGroupInvites() {
  const { toast } = useToast();
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const inviteFriends = useMutation({
    mutationFn: async ({ groupId, userIds }: { groupId: string; userIds: string[] }) => {
      const { data, error } = await untypedRpc<unknown[]>('invite_friends_to_group', {
        p_group_id: groupId,
        p_friend_ids: [...new Set(userIds)],
      });
      if (error) throw error;
      return data ?? [];
    },
    onSuccess: (data) => {
      const n = Array.isArray(data) ? data.length : 0;
      toast({
        title: t('groups.toast.invitesSent', 'Invites sent'),
        description: t('groups.toast.invitedCount', 'Invited: {{n}}', { n }),
      });
    },
    onError: (error) => {
      toast({
        title: t('common.error', 'Error'),
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  const createInviteLink = useMutation({
    mutationFn: async (groupId: string): Promise<string> => {
      const { data, error } = await untypedRpc<{ token?: string }>('create_group_invite', {
        p_group_id: groupId,
        p_invited_user_id: null,
        p_email: null,
      });
      if (error) throw error;
      const token = data?.token;
      if (!token) throw new Error('No invite token returned');
      return inviteUrl(token);
    },
  });

  const acceptInvite = useMutation({
    mutationFn: async (token: string) => {
      const { data, error } = await untypedRpc<{ group_id: string }>('accept_group_invite', {
        p_token: token,
      });
      if (error) throw error;
      return data as { group_id: string };
    },
    onSuccess: () => invalidateGroupQueries(queryClient),
    onError: (error) => {
      toast({
        title: t('groups.toast.inviteFailed', 'Could not accept invite'),
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  return {
    inviteFriends: inviteFriends.mutateAsync,
    isInviting: inviteFriends.isPending,
    createInviteLink: createInviteLink.mutateAsync,
    isCreatingLink: createInviteLink.isPending,
    acceptInvite: acceptInvite.mutateAsync,
    isAccepting: acceptInvite.isPending,
  };
}

/** Resolve an invite token for the accept-invite landing page. */
export function useResolveGroupInvite(token?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['group-invite', token, user?.id],
    queryFn: async () => {
      const { data, error } = await untypedRpc<ResolvedInvite>('resolve_group_invite', {
        p_token: token,
      });
      if (error) throw error;
      return data;
    },
    enabled: !!token,
  });
}
