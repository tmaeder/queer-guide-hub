import { jsonValue } from '@/lib/jsonValue';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { useToast } from '@/hooks/use-toast';

export interface GroupPost {
  id: string;
  group_id: string;
  user_id: string;
  content: string;
  post_type: 'text' | 'announcement' | 'poll';
  is_pinned: boolean;
  likes_count: number;
  comments_count: number;
  poll_data?: {
    question: string;
    options: string[];
    multiple_choice?: boolean;
    expires_at?: string;
  } | null;
  images?: string[] | null;
  mentions?: Array<{ user_id: string; username: string }>;
  created_at: string;
  updated_at: string;
  // Joined data
  profiles?: {
    display_name: string;
    avatar_url: string;
  };
  user_liked?: boolean;
  user_vote?: number | null;
}

export interface GroupComment {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  parent_comment_id?: string | null;
  likes_count: number;
  mentions?: Array<{ user_id: string; username: string }>;
  created_at: string;
  updated_at: string;
  // Joined data
  profiles?: {
    display_name: string;
    avatar_url: string;
  };
  user_liked?: boolean;
  replies?: GroupComment[];
}

function parsePollData(value: unknown): GroupPost['poll_data'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const poll = value as Record<string, unknown>;
  if (
    typeof poll.question !== 'string' ||
    !Array.isArray(poll.options) ||
    !poll.options.every((option) => typeof option === 'string')
  )
    return null;
  return {
    question: poll.question,
    options: poll.options,
    multiple_choice: typeof poll.multiple_choice === 'boolean' ? poll.multiple_choice : undefined,
    expires_at: typeof poll.expires_at === 'string' ? poll.expires_at : undefined,
  };
}

export const useGroupPosts = (groupId: string) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch group posts
  const { data: posts = [], isLoading } = useQuery({
    queryKey: ['group-posts', groupId],
    queryFn: async () => {
      // Fetch posts, likes, and votes all in parallel
      const [postsResult, likesResult, votesResult] = await Promise.all([
        supabase
          .from('group_posts')
          .select('*, profiles!group_posts_user_id_fkey(display_name, avatar_url)')
          .eq('group_id', groupId)
          .order('is_pinned', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('group_post_likes')
          .select('post_id')
          .eq('user_id', user?.id || ''),
        supabase
          .from('group_poll_votes')
          .select('post_id, option_index')
          .eq('user_id', user?.id || ''),
      ]);

      if (postsResult.error) throw postsResult.error;
      const data = postsResult.data;

      const likes = likesResult.data;
      const votes = votesResult.data;

      return (data || []).map((post) => {
        const profile = post.profiles;
        return {
          ...post,
          post_type: post.post_type as 'text' | 'announcement' | 'poll',
          profiles: profile
            ? {
                display_name: profile.display_name || 'Unknown User',
                avatar_url: profile.avatar_url || '',
              }
            : { display_name: 'Unknown User', avatar_url: '' },
          user_liked: likes?.some((like) => like.post_id === post.id) || false,
          user_vote: votes?.find((vote) => vote.post_id === post.id)?.option_index || null,
          poll_data: parsePollData(post.poll_data),
          mentions: (post.mentions as Array<{ user_id: string; username: string }>) || [],
        };
      });
    },
    enabled: !!user && !!groupId,
  });

  // Optimistically flip the heart fill + count for one post so liking feels
  // instant, before the server round-trip settles. onError restores the snapshot.
  const patchGroupLike = (postId: string, liked: boolean) => {
    queryClient.setQueryData<typeof posts>(['group-posts', groupId], (prev) => {
      if (!prev) return prev;
      return prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              user_liked: liked,
              likes_count: Math.max(0, (p.likes_count ?? 0) + (liked ? 1 : -1)),
            }
          : p,
      );
    });
  };

  // Fetch group members for @mentions and member list
  const { data: groupMembers = [] } = useQuery({
    queryKey: ['group-members', groupId],
    queryFn: async () => {
      const { data: memberships, error } = await supabase
        .from('group_memberships')
        .select(
          'user_id, role, joined_at, profiles!group_memberships_user_id_fkey(display_name, avatar_url)',
        )
        .eq('group_id', groupId)
        .order('role', { ascending: true })
        .order('joined_at', { ascending: true });

      if (error) throw error;

      return (
        memberships?.map((membership) => {
          const profile = membership.profiles;
          return {
            user_id: membership.user_id,
            role: membership.role,
            joined_at: membership.joined_at,
            profiles: {
              display_name: profile?.display_name || 'Unknown User',
              avatar_url: profile?.avatar_url || '',
              social_links: {},
            },
          };
        }) || []
      );
    },
    enabled: !!user && !!groupId,
  });

  // Create post mutation
  const createPostMutation = useMutation({
    mutationFn: async ({
      content,
      postType = 'text',
      isPinned = false,
      pollData = null,
      mentions = [],
    }: {
      content: string;
      postType?: 'text' | 'announcement' | 'poll';
      isPinned?: boolean;
      pollData?: Record<string, unknown> | null;
      mentions?: Array<{ user_id: string; username: string }>;
    }) => {
      if (!user?.id) throw new Error('User not authenticated');

      const { data, error } = await supabase
        .from('group_posts')
        .insert({
          group_id: groupId,
          user_id: user.id,
          content,
          post_type: postType,
          is_pinned: isPinned,
          poll_data: jsonValue(pollData),
          mentions: mentions,
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-posts', groupId] });
      toast({
        title: 'Post created',
        description: 'Your post has been shared with the group.',
      });
    },
    onError: (error) => {
      toast({
        title: 'Failed to create post',
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  // Like post mutation
  const likePostMutation = useMutation({
    mutationFn: async (postId: string) => {
      if (!user?.id) throw new Error('User not authenticated');

      const { error } = await supabase.from('group_post_likes').insert({
        post_id: postId,
        user_id: user.id,
      });

      if (error) throw error;
    },
    onMutate: async (postId: string) => {
      await queryClient.cancelQueries({ queryKey: ['group-posts', groupId] });
      const snapshot = queryClient.getQueryData(['group-posts', groupId]);
      patchGroupLike(postId, true);
      return { snapshot };
    },
    onError: (_err, _postId, ctx) => {
      if (ctx?.snapshot !== undefined) {
        queryClient.setQueryData(['group-posts', groupId], ctx.snapshot);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-posts', groupId] });
    },
  });

  // Unlike post mutation
  const unlikePostMutation = useMutation({
    mutationFn: async (postId: string) => {
      if (!user?.id) throw new Error('User not authenticated');

      const { error } = await supabase
        .from('group_post_likes')
        .delete()
        .eq('post_id', postId)
        .eq('user_id', user.id);

      if (error) throw error;
    },
    onMutate: async (postId: string) => {
      await queryClient.cancelQueries({ queryKey: ['group-posts', groupId] });
      const snapshot = queryClient.getQueryData(['group-posts', groupId]);
      patchGroupLike(postId, false);
      return { snapshot };
    },
    onError: (_err, _postId, ctx) => {
      if (ctx?.snapshot !== undefined) {
        queryClient.setQueryData(['group-posts', groupId], ctx.snapshot);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-posts', groupId] });
    },
  });

  // Vote on poll mutation
  const voteOnPollMutation = useMutation({
    mutationFn: async ({ postId, optionIndex }: { postId: string; optionIndex: number }) => {
      if (!user?.id) throw new Error('User not authenticated');

      const { error } = await supabase.from('group_poll_votes').upsert({
        post_id: postId,
        user_id: user.id,
        option_index: optionIndex,
      });

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-posts', groupId] });
    },
  });

  // Pin/unpin post mutation
  const togglePinMutation = useMutation({
    mutationFn: async ({ postId, isPinned }: { postId: string; isPinned: boolean }) => {
      const { error } = await supabase
        .from('group_posts')
        .update({ is_pinned: isPinned })
        .eq('id', postId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-posts', groupId] });
      toast({
        title: 'Post updated',
        description: 'Post pin status has been updated.',
      });
    },
  });

  return {
    posts,
    groupMembers,
    isLoading,
    createPost: createPostMutation.mutate,
    isCreatingPost: createPostMutation.isPending,
    likePost: likePostMutation.mutate,
    unlikePost: unlikePostMutation.mutate,
    isLikingPost: likePostMutation.isPending || unlikePostMutation.isPending,
    voteOnPoll: voteOnPollMutation.mutate,
    isVoting: voteOnPollMutation.isPending,
    togglePin: togglePinMutation.mutate,
    isTogglingPin: togglePinMutation.isPending,
  };
};

export interface GroupFeedPost {
  id: string;
  group_id: string;
  content: string;
  post_type: string;
  created_at: string;
  group_name: string;
  author_name: string;
  author_avatar: string | null;
}

/** Newest posts across every group the signed-in member belongs to (RLS keeps it to their groups). */
export const useMyGroupsFeed = (enabled = true) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['my-groups-feed', user?.id ?? null],
    enabled: !!user && enabled,
    queryFn: async (): Promise<GroupFeedPost[]> => {
      const { data, error } = await supabase
        .from('group_posts')
        .select(
          'id, group_id, content, post_type, created_at, community_groups!group_posts_group_id_fkey(name), profiles!group_posts_user_id_fkey(display_name, avatar_url)',
        )
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []).map((row) => {
        const r = row as Record<string, unknown>;
        const group = r.community_groups as { name?: string } | null;
        const author = r.profiles as { display_name?: string; avatar_url?: string } | null;
        return {
          id: r.id as string,
          group_id: r.group_id as string,
          content: (r.content as string) ?? '',
          post_type: (r.post_type as string) ?? 'text',
          created_at: r.created_at as string,
          group_name: group?.name || 'Group',
          author_name: author?.display_name || 'Member',
          author_avatar: author?.avatar_url || null,
        };
      });
    },
  });
};
