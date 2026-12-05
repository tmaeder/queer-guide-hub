import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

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

export function useUserRelationships() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [relationships, setRelationships] = useState<UserRelationship[]>([]);
  // `loading` only guards action buttons. These two let a list tell "not
  // fetched yet" and "fetch failed" apart from "genuinely empty" — without
  // them all three rendered the same "no friends" empty state.
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch all relationships for the current user
  const fetchRelationships = async () => {
    if (!user) return;
    
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('user_relationships')
        .select('*')
        .or(`user_id.eq.${user.id},target_user_id.eq.${user.id}`);

      if (error) throw error;
      setRelationships((data || []) as UserRelationship[]);
      setError(null);
    } catch (error) {
      console.error('Error fetching relationships:', error);
      setError(error instanceof Error ? error.message : String(error));
      toast({
        title: "Error",
        description: "Failed to fetch relationships",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  };

  // Add friend (send friend request)
  const addFriend = async (targetUserId: string) => {
    if (!user) return { error: 'Not authenticated' };

    const theirRequest = relationships.find(
      (r) =>
        r.user_id === targetUserId &&
        r.target_user_id === user.id &&
        r.relationship_type === 'friend',
    );
    if (theirRequest) return acceptFriendRequest(theirRequest.id);

    try {
      const { error } = await supabase
        .from('user_relationships')
        .insert({
          user_id: user.id,
          target_user_id: targetUserId,
          relationship_type: 'friend',
          status: 'pending'
        });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Friend request sent!",
      });

      await fetchRelationships();
      return { error: null };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Error sending friend request:', error);
      toast({
        title: "Error",
        // Generic on purpose: the RLS message would reveal a block.
        description: "Failed to send friend request",
        variant: "destructive",
      });
      return { error: message };
    }
  };

  // Block user
  const blockUser = async (targetUserId: string) => {
    if (!user) return { error: 'Not authenticated' };

    try {
      const { error } = await blockUserAs(user.id, targetUserId);
      if (error) throw error;

      toast({
        title: "Success",
        description: "User blocked",
      });

      await fetchRelationships();
      return { error: null };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Error blocking user:', error);
      toast({
        title: "Error",
        description: message || "Failed to block user",
        variant: "destructive",
      });
      return { error: message };
    }
  };

  // Accept friend request
  const acceptFriendRequest = async (relationshipId: string) => {
    try {
      const { error } = await supabase
        .from('user_relationships')
        .update({ status: 'accepted' })
        .eq('id', relationshipId);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Friend request accepted!",
      });

      await fetchRelationships();
      return { error: null };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Error accepting friend request:', error);
      toast({
        title: "Error",
        description: message || "Failed to accept friend request",
        variant: "destructive",
      });
      return { error: message };
    }
  };

  // Reject friend request
  const rejectFriendRequest = async (relationshipId: string) => {
    try {
      const { error } = await supabase
        .from('user_relationships')
        .update({ status: 'rejected' })
        .eq('id', relationshipId);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Friend request rejected",
      });

      await fetchRelationships();
      return { error: null };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Error rejecting friend request:', error);
      toast({
        title: "Error",
        description: message || "Failed to reject friend request",
        variant: "destructive",
      });
      return { error: message };
    }
  };

  // Remove relationship (unfriend or unblock)
  const removeRelationship = async (targetUserId: string) => {
    if (!user) return { error: 'Not authenticated' };

    try {
      const { error } = await clearRelationshipWith(user.id, targetUserId);
      if (error) throw error;

      toast({
        title: "Success",
        description: "Relationship removed",
      });

      await fetchRelationships();
      return { error: null };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Error removing relationship:', error);
      toast({
        title: "Error",
        description: message || "Failed to remove relationship",
        variant: "destructive",
      });
      return { error: message };
    }
  };

  // Get relationship status with a specific user
  const getRelationshipStatus = (targetUserId: string) => {
    if (!user) return null;

    const sentRelationship = relationships.find(
      r => r.user_id === user.id && r.target_user_id === targetUserId
    );
    
    const receivedRelationship = relationships.find(
      r => r.user_id === targetUserId && r.target_user_id === user.id
    );

    if (sentRelationship) {
      return {
        type: sentRelationship.relationship_type,
        status:
          sentRelationship.status === 'rejected' ? ('pending' as const) : sentRelationship.status,
        direction: 'sent' as const,
        relationship: sentRelationship
      };
    }

    if (receivedRelationship) {
      return {
        type: receivedRelationship.relationship_type,
        status: receivedRelationship.status,
        direction: 'received' as const,
        relationship: receivedRelationship
      };
    }

    return null;
  };

  // Get friends list
  const getFriends = () => {
    if (!user) return [];
    
    return relationships.filter(r => 
      r.relationship_type === 'friend' && 
      r.status === 'accepted' &&
      (r.user_id === user.id || r.target_user_id === user.id)
    );
  };

  // Get pending friend requests (received)
  const getPendingRequests = () => {
    if (!user) return [];
    
    return relationships.filter(r => 
      r.relationship_type === 'friend' && 
      r.status === 'pending' &&
      r.target_user_id === user.id
    );
  };

  // Get pending friend requests the current user sent and the other side
  // has not answered yet.
  const getSentRequests = () => {
    if (!user) return [];

    return relationships.filter(r =>
      r.relationship_type === 'friend' &&
      r.status === 'pending' &&
      r.user_id === user.id
    );
  };

  useEffect(() => {
    if (user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
      fetchRelationships();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchRelationships defined above, re-run on user change
  }, [user]);

  return {
    relationships,
    loading,
    hasLoaded,
    error,
    addFriend,
    blockUser,
    acceptFriendRequest,
    rejectFriendRequest,
    removeRelationship,
    getRelationshipStatus,
    getFriends,
    getPendingRequests,
    getSentRequests,
    refetch: fetchRelationships
  };
}