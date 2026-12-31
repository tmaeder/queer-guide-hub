import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { withLinkedCityNames } from '@/hooks/withLinkedCityNames';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import type { Track } from '@/components/transit/routeBulletMap';
import type { SocialAccount } from '@/lib/socialAccounts';

export interface ProfilePage {
  public_page?: boolean;
  theme: Track | null;
  event_ids: string[];
}

/** Profile colour and featured events (get_profile_page applies the profile's visibility). */
export function useProfilePage(userId: string | undefined) {
  return useQuery({
    queryKey: ['profile-page', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await untypedRpc<ProfilePage | null>('get_profile_page', {
        p_user_id: userId,
      });
      if (error) throw error;
      return data;
    },
  });
}

export function useSaveProfilePage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<ProfilePage>) => {
      if (!user) throw new Error('Sign in first');
      const { error } = await untypedFrom('profile_pages').upsert({
        user_id: user.id,
        ...patch,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile-page', user?.id] }),
  });
}

export interface PublicLinkPage {
  user_id: string;
  username: string;
  avatar_url: string | null;
  avatar_config: unknown;
  bio: string | null;
  pronouns?: string | null;
  identity_flags?: string[];
  theme: Track | null;
  event_ids: string[];
  links: SocialAccount[];
}

/** The opt-in signed-out link page at /u/:handle. Null = no public page. */
export function usePublicLinkPage(username: string | undefined) {
  return useQuery({
    queryKey: ['public-link-page', username?.toLowerCase()],
    enabled: !!username,
    queryFn: async () => {
      const { data, error } = await untypedRpc<PublicLinkPage | null>('get_public_link_page', {
        p_username: username,
      });
      if (error) throw error;
      return data;
    },
  });
}

export interface FeaturedEvent {
  id: string;
  title: string;
  slug: string;
  start_date: string | null;
  city: string | null;
}

/** Featured events, in the owner's order. Events RLS hides safety-gated ones from signed-out readers. */
export function useFeaturedEvents(ids: string[] | undefined) {
  return useQuery({
    queryKey: ['featured-events', ids],
    enabled: !!ids?.length,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select(
          'id, title, slug, start_date, city, city_id, country_id, is_public, safety_gated, gated_location_private',
        )
        .in('id', ids!);
      if (error) throw error;
      const named = await withLinkedCityNames(
        data as (FeaturedEvent & { city_id: string | null })[],
      );
      const byId = new Map<string, FeaturedEvent>(named.map((e) => [e.id, e]));
      return ids!.map((id) => byId.get(id)).filter((e): e is FeaturedEvent => !!e);
    },
  });
}

/** Event id for a slug (featured-events picker works from agenda links). */
export async function eventIdForSlug(slug: string) {
  const { data } = await supabase.from('events').select('id').eq('slug', slug).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/** Counts a profile view or link click for the owner's stats. Fire and forget. */
export function recordProfileHit(userId: string, kind: 'view' | 'qr' | 'link', target = '') {
  void untypedRpc('record_profile_hit', {
    p_user_id: userId,
    p_kind: kind,
    p_target: target,
  });
}

export interface ProfileStats {
  views: number;
  qr_scans: number;
  link_clicks: number;
  by_day: { day: string; views: number }[];
  links: { url: string; clicks: number }[];
}

export function useProfileStats(enabled: boolean, days = 30) {
  return useQuery({
    queryKey: ['profile-stats', days],
    enabled,
    queryFn: async () => {
      const { data, error } = await untypedRpc<ProfileStats>('get_my_profile_stats', {
        p_days: days,
      });
      if (error) throw error;
      return data;
    },
  });
}

export function useUsernameAliases() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['username-aliases', user?.id];
  const list = useQuery({
    queryKey: key,
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedFrom('username_aliases')
        .select('alias')
        .order('created_at');
      if (error) throw error;
      return (data as { alias: string }[]).map((r) => r.alias);
    },
  });
  const add = useMutation({
    mutationFn: async (alias: string) => {
      const { data, error } = await untypedRpc<{ ok: boolean; error?: string }>(
        'add_username_alias',
        { p_alias: alias },
      );
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error ?? 'unavailable');
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: async (alias: string) => {
      const { error } = await untypedRpc('remove_username_alias', { p_alias: alias });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return { aliases: list.data ?? [], add, remove };
}
