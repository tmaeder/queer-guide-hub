import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';

export type SocialFeatureKey =
  'playlist' | 'couple_links' | 'wing_queer' | 'patch_vest' | 'mixers' | 'travel_shield';

export function useSocialFeatureFlags() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['social-feature-flags', user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<SocialFeatureKey, boolean>> => {
      const { data, error } =
        await untypedRpc<{ feature_key: SocialFeatureKey; enabled: boolean }[]>(
          'social_feature_snapshot',
        );
      if (error) throw error;
      const flags = Object.fromEntries((data ?? []).map((row) => [row.feature_key, row.enabled]));
      return flags as Record<SocialFeatureKey, boolean>;
    },
  });
}
