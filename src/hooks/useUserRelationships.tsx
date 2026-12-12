import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { invalidateRelationshipQueries } from '@/lib/socialInteractionCache';

export type RelationshipType = 'friend' | 'block';
export type RelationshipStatus = 'pending' | 'accepted' | 'rejected';

export interface UserRelationship {
  id: string;
  user_id: string;
  target_user_id: string;
  relationship_type: RelationshipType;
  status: RelationshipStatus;
  created_at: string;
  updated_at: string;
}

/**
 * Delete every row that ties `me` to `target`: my own row of any type (cancel,
 * unfriend, unblock) plus a friend row they sent me (unfriend a friendship they
 * started). A block THEY placed on me is never matched, and RLS refuses it anyway.
 */
export function clearRelationshipWith(me: string, target: string) {
  return supabase
    .from('user_relationships')
    .delete()
    .or(
      `and(user_id.eq.${me},target_user_id.eq.${target}),` +
        `and(user_id.eq.${target},target_user_id.eq.${me},relationship_type.eq.friend)`,
    );
}

/** Block `target`, first dropping any friendship/request between us (the pair is UNIQUE). */
export async function blockUserAs(me: string, target: string) {
  const cleared = await clearRelationshipWith(me, target);
  if (cleared.error) return cleared;
  return supabase.from('user_relationships').insert({
    user_id: me,
    target_user_id: target,
    relationship_type: 'block',
    status: 'accepted',
  });
}

export const relationshipsQueryKey = (userId: string | undefined) =>
  ['user-relationships', userId] as const;

/**
 * Every component that reads friends/requests/blocks shares ONE cached list
 * (profile button, Friends page, Hub overview and peeks, invite dialog), so an
 * action taken in one place shows up everywhere without a reload.
 */
export function useUserRelationships() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = relationshipsQueryKey(user?.id);

  const query = useQuery({
    queryKey,
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_relationships')
        .select('*')
        .or(`user_id.eq.${user!.id},target_user_id.eq.${user!.id}`);
      if (error) throw error;
      return (data ?? []) as UserRelationship[];
    },
  });
  const relationships = query.data ?? [];

  const mutationKey = ['relationship-write', user?.id];
  const pendingWrites = useIsMutating({ mutationKey });

  /** Run one write, toast the outcome, refresh the shared list. */
  const mutation = useMutation({
    mutationKey,
    mutationFn: async ({
      write,
      ok,
      fail,
      showDetail,
    }: {
      write: () => PromiseLike<{ error: unknown }>;
      ok: string;
      fail: string;
      showDetail: boolean;
    }) => {
      if (!user) return { error: 'Not authenticated' };
      try {
        const { error } = await write();
        if (error) throw error;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : String((error as { message?: string } | null)?.message ?? error);
        toast({
          title: t('common.error', 'Error'),
          description: showDetail ? message : fail,
          variant: 'destructive',
        });
        return { error: message };
      }
      await invalidateRelationshipQueries(queryClient, user.id);
      toast({ title: ok });
      return { error: null };
    },
  });
  const run = (
    write: () => PromiseLike<{ error: unknown }>,
    ok: string,
    fail: string,
    showDetail = true,
  ) => mutation.mutateAsync({ write, ok, fail, showDetail });

  const acceptFriendRequest = (relationshipId: string) =>
    run(
      () =>
        supabase.from('user_relationships').update({ status: 'accepted' }).eq('id', relationshipId),
      t('friends.toast.accepted', 'Friend request accepted.'),
      t('friends.toast.acceptFailed', 'Could not accept the friend request.'),
    );

  const rejectFriendRequest = (relationshipId: string) =>
    run(
      () =>
        supabase.from('user_relationships').update({ status: 'rejected' }).eq('id', relationshipId),
      t('friends.toast.declined', 'Friend request declined.'),
      t('friends.toast.declineFailed', 'Could not decline the friend request.'),
    );

  const addFriend = (targetUserId: string) => {
    // They already asked: accept theirs instead of creating a mirror request.
    const theirRequest = relationships.find(
      (r) =>
        r.user_id === targetUserId &&
        r.target_user_id === user?.id &&
        r.relationship_type === 'friend',
    );
    if (theirRequest) return acceptFriendRequest(theirRequest.id);
    return run(
      () =>
        supabase.from('user_relationships').insert({
          user_id: user!.id,
          target_user_id: targetUserId,
          relationship_type: 'friend',
          status: 'pending',
        }),
      t('friends.toast.sent', 'Friend request sent.'),
      t('friends.toast.sendFailed', 'Could not send the friend request.'),
      // Generic on purpose: the RLS message would reveal a block.
      false,
    );
  };

  const blockUser = (targetUserId: string) =>
    run(
      () => blockUserAs(user!.id, targetUserId),
      t('friends.toast.blocked', 'User blocked.'),
      t('friends.toast.blockFailed', 'Could not block this user.'),
    );

  /** Unfriend, withdraw a request, or unblock — whatever ties us together. */
  const removeRelationship = (targetUserId: string) =>
    run(
      () => clearRelationshipWith(user!.id, targetUserId),
      t('friends.toast.removed', 'Removed.'),
      t('friends.toast.removeFailed', 'Could not remove.'),
    );

  const getRelationshipStatus = (targetUserId: string) => {
    if (!user) return null;
    const sent = relationships.find(
      (r) => r.user_id === user.id && r.target_user_id === targetUserId,
    );
    if (sent) {
      return {
        type: sent.relationship_type,
        // A rejection is never revealed to the sender: it stays "Request sent".
        status: sent.status === 'rejected' ? ('pending' as const) : sent.status,
        direction: 'sent' as const,
        relationship: sent,
      };
    }
    const received = relationships.find(
      (r) => r.user_id === targetUserId && r.target_user_id === user.id,
    );
    if (received) {
      return {
        type: received.relationship_type,
        status: received.status,
        direction: 'received' as const,
        relationship: received,
      };
    }
    return null;
  };

  const friendRows = (pred: (r: UserRelationship) => boolean) =>
    user ? relationships.filter((r) => r.relationship_type === 'friend' && pred(r)) : [];

  const getFriends = () => {
    const friendsByUser = new Map<string, UserRelationship>();
    for (const relationship of friendRows((r) => r.status === 'accepted')) {
      const friendId =
        relationship.user_id === user?.id ? relationship.target_user_id : relationship.user_id;
      friendsByUser.set(friendId, relationship);
    }
    return [...friendsByUser.values()];
  };
  const getPendingRequests = () =>
    friendRows((r) => r.status === 'pending' && r.target_user_id === user!.id);
  // Rejected stays listed as sent: same rule as getRelationshipStatus.
  const getSentRequests = () =>
    friendRows((r) => r.status !== 'accepted' && r.user_id === user!.id);

  return {
    relationships,
    loading: query.isFetching || pendingWrites > 0,
    hasLoaded: query.isSuccess,
    error: query.error ? String((query.error as Error).message ?? query.error) : null,
    addFriend,
    blockUser,
    acceptFriendRequest,
    rejectFriendRequest,
    removeRelationship,
    getRelationshipStatus,
    getFriends,
    getPendingRequests,
    getSentRequests,
    refetch: () => query.refetch(),
  };
}
