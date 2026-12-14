import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import type { InterestCategory } from '@/lib/interestCategories';

/**
 * Member interests (migration 99991797221737).
 *
 * One vocabulary (`interest_terms`, a registry over `unified_tags`) and one
 * store (`user_interests`). People matching reads these picks; the place
 * "vibes" in `profiles.interests` are a separate list for ranking places.
 *
 * Other members' interests come only through `get_member_interests`, which
 * applies the member's interests visibility server-side and marks the ones the
 * viewer shares.
 */

/** Enough to find common ground; the database enforces the same limit. */
export const MAX_INTERESTS = 12;

export interface InterestTerm {
  tagId: string;
  slug: string;
  name: string;
  category: InterestCategory;
  sortOrder: number;
}

export interface MemberInterest extends InterestTerm {
  /** True when the signed-in viewer picked it too. Never true on your own profile. */
  shared: boolean;
}

interface TermRow {
  tag_id: string;
  slug: string;
  name: string;
  category: InterestCategory;
  sort_order: number;
}

const toTerm = (r: TermRow): InterestTerm => ({
  tagId: r.tag_id,
  slug: r.slug,
  name: r.name,
  category: r.category,
  sortOrder: r.sort_order,
});

export function useInterestVocabulary() {
  return useQuery({
    queryKey: ['interest-vocabulary'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<InterestTerm[]> => {
      const { data, error } = await untypedRpc<TermRow[]>('interest_vocabulary');
      if (error) throw new Error(error.message);
      return (data ?? []).map(toTerm);
    },
  });
}

/** The signed-in member's own picks, with add/remove. */
export function useMyInterests() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const key = ['my-interests', user?.id];

  const { data: tagIds = [], isLoading } = useQuery({
    queryKey: key,
    enabled: !!user,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await untypedFrom('user_interests')
        .select('tag_id')
        .eq('user_id', user!.id);
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => r.tag_id as string);
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ tagId, add }: { tagId: string; add: boolean }) => {
      const query = add
        ? untypedFrom('user_interests').insert({ user_id: user!.id, tag_id: tagId })
        : untypedFrom('user_interests').delete().eq('user_id', user!.id).eq('tag_id', tagId);
      const { error } = await query;
      if (error) throw new Error(error.message);
    },
    onMutate: async ({ tagId, add }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<string[]>(key) ?? [];
      queryClient.setQueryData<string[]>(
        key,
        add ? [...previous, tagId] : previous.filter((id) => id !== tagId),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx) queryClient.setQueryData(key, ctx.previous);
      toast({ title: 'Could not save your interests', variant: 'destructive' });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['member-interests'] });
    },
  });

  const has = (tagId: string) => tagIds.includes(tagId);
  const toggle = (tagId: string) => {
    if (!user) return;
    const add = !has(tagId);
    if (add && tagIds.length >= MAX_INTERESTS) return;
    mutation.mutate({ tagId, add });
  };

  return {
    tagIds,
    has,
    toggle,
    isLoading,
    signedIn: !!user,
    atLimit: tagIds.length >= MAX_INTERESTS,
  };
}

/** Another member's interests as the viewer may see them. */
export function useMemberInterests(userId: string | null | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['member-interests', userId, user?.id ?? null],
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<MemberInterest[]> => {
      const { data, error } = await untypedRpc<Array<TermRow & { shared: boolean }>>(
        'get_member_interests',
        { p_user_id: userId },
      );
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => ({ ...toTerm(r), shared: !!r.shared }));
    },
  });
}

export interface SharedInterests {
  /** Rarest first, at most 3. */
  names: string[];
  total: number;
}

/**
 * Interests the viewer shares with each of these members, for the
 * "You share: …" line on person cards. One request per list. Members whose
 * interests the viewer may not see are absent from the map.
 */
export function useSharedInterests(userIds: readonly string[]) {
  const { user } = useAuth();
  const ids = [...new Set(userIds)].sort();
  return useQuery({
    queryKey: ['shared-interests', user?.id ?? null, ids],
    enabled: !!user && ids.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Map<string, SharedInterests>> => {
      const { data, error } = await untypedRpc<
        Array<{ user_id: string; names: string[] | null; total: number }>
      >('shared_interests_with', { p_user_ids: ids });
      if (error) throw new Error(error.message);
      return new Map(
        (data ?? []).map((r) => [r.user_id, { names: r.names ?? [], total: r.total }]),
      );
    },
  });
}
