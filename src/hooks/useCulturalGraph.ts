import { MATCHING_QUERY_KEYS } from '@/lib/intimate/matching';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type {
  CulturalContext,
  CulturalNodeSummary,
  CulturalPlacement,
  HankySide,
} from '@/types/cultural';
import { useAuth } from '@/hooks/useAuth';

export function useCulturalNodes(options?: {
  artifactKind?: CulturalNodeSummary['artifact_kind'];
  includeAdult?: boolean;
}) {
  return useQuery({
    queryKey: ['cultural-nodes', options?.artifactKind ?? 'all', options?.includeAdult ?? false],
    queryFn: async () => {
      let query = untypedFrom('cultural_nodes')
        .select(
          'id,slug,node_kind,artifact_kind,name,description,era_label,sensitivity,status,metadata',
        )
        .eq('status', 'published')
        .order('name');
      if (options?.artifactKind) query = query.eq('artifact_kind', options.artifactKind);
      if (!options?.includeAdult) query = query.eq('sensitivity', 'standard');
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as CulturalNodeSummary[];
    },
    staleTime: 10 * 60_000,
  });
}

export interface CulturalNodeDetail extends CulturalNodeSummary {
  cultural_variants: Array<{
    id: string;
    slug: string;
    label: string;
    region_code: string | null;
    valid_from: string | null;
    valid_through: string | null;
    canonical_palette: string[];
    render_spec: Record<string, unknown>;
    cultural_sources: { title: string; url: string | null; attribution: string | null } | null;
  }>;
  cultural_claims: Array<{
    predicate: string;
    value_text: string | null;
    geography_code: string | null;
    valid_from: string | null;
    valid_through: string | null;
    cultural_sources: { title: string; url: string | null; attribution: string | null } | null;
  }>;
}

export function useCulturalNode(slug: string | undefined) {
  return useQuery({
    queryKey: ['cultural-node', slug],
    enabled: !!slug,
    queryFn: async () => {
      const { data, error } = await untypedFrom('cultural_nodes')
        .select(
          'id,slug,node_kind,artifact_kind,name,description,era_label,sensitivity,status,metadata,cultural_variants!cultural_variants_node_id_fkey(id,slug,label,region_code,valid_from,valid_through,canonical_palette,render_spec,cultural_sources(title,url,attribution)),cultural_claims!cultural_claims_subject_node_id_fkey(predicate,value_text,geography_code,valid_from,valid_through,cultural_sources(title,url,attribution))',
        )
        .eq('slug', slug as string)
        .eq('status', 'published')
        .eq('cultural_variants.status', 'published')
        .eq('cultural_claims.status', 'published')
        .maybeSingle();
      if (error) throw error;
      return data as unknown as CulturalNodeDetail | null;
    },
    staleTime: 10 * 60_000,
  });
}

export function useCulturalNeighborhood(nodeId: string | undefined) {
  return useQuery({
    queryKey: ['cultural-neighborhood', nodeId],
    enabled: !!nodeId,
    queryFn: async () => {
      const { data, error } = await untypedRpc<{
        nodes: Array<{
          id: string;
          slug: string;
          name: string;
          nodeKind: string;
          artifactKind: CulturalNodeSummary['artifact_kind'];
          eraLabel: string | null;
          depth: number;
        }>;
      }>('explore_cultural_graph', { p_node_id: nodeId, p_depth: 2, p_locale: 'en' });
      if (error) throw new Error(error.message);
      return data?.nodes ?? [];
    },
  });
}

export function useCulturalContext(
  entityType: string | null | undefined,
  entityId: string | null | undefined,
  placement?: CulturalPlacement,
) {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: ['cultural-context', entityType, entityId, placement, i18n.resolvedLanguage],
    enabled: !!entityType && !!entityId,
    queryFn: async () => {
      const { data, error } = await untypedRpc<CulturalContext>('get_cultural_context', {
        p_entity_type: entityType,
        p_entity_id: entityId,
        p_placement: placement ?? null,
        p_locale: i18n.resolvedLanguage ?? 'en',
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });
}

export interface OwnHankySignal {
  id: string;
  variant_id: string;
  side: HankySide;
  visibility: 'private' | 'members_adult' | 'public_adult';
  region_code: string | null;
  revoked_at: string | null;
  cultural_variants?: {
    label: string;
    render_spec: { registryId?: string };
  } | null;
}

export interface CulturalPreferences {
  followed_node_ids: string[];
  line_node_ids: string[];
  theme_mode: 'standard' | 'my_lines';
}

export function useMyCulturalPreferences() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['my-cultural-preferences', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedFrom('user_cultural_preferences')
        .select('followed_node_ids,line_node_ids,theme_mode')
        .eq('user_id', user?.id as string)
        .maybeSingle();
      if (error) throw error;
      return (data ?? {
        followed_node_ids: [],
        line_node_ids: [],
        theme_mode: 'standard',
      }) as CulturalPreferences;
    },
  });
}

export function useSetCulturalPreferences() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (preferences: CulturalPreferences) => {
      if (!user) throw new Error('Sign in to save My Lines.');
      const { error } = await untypedFrom('user_cultural_preferences').upsert({
        user_id: user.id,
        ...preferences,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-cultural-preferences', user?.id] }),
        ...MATCHING_QUERY_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ]);
    },
  });
}

export function useMyHankySignals() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['my-hanky-signals', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedFrom('user_hanky_signals')
        .select(
          'id,variant_id,side,visibility,region_code,revoked_at,cultural_variants(label,render_spec)',
        )
        .eq('user_id', user?.id as string)
        .is('revoked_at', null)
        .order('created_at');
      if (error) throw error;
      return (data ?? []) as unknown as OwnHankySignal[];
    },
  });
}

export function useHankyVariants() {
  return useQuery({
    queryKey: ['cultural-hanky-variants'],
    queryFn: async () => {
      const { data, error } = await untypedFrom('cultural_variants')
        .select('id,label,render_spec,cultural_nodes!inner(artifact_kind,status)')
        .eq('status', 'published')
        .eq('cultural_nodes.artifact_kind', 'hanky_code')
        .eq('cultural_nodes.status', 'published')
        .order('label');
      if (error) throw error;
      return (data ?? []) as unknown as Array<{
        id: string;
        label: string;
        render_spec: { registryId?: string };
      }>;
    },
    staleTime: 60 * 60_000,
  });
}

export function useSetHankySignal() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      variantId,
      side,
      visibility = 'public_adult',
    }: {
      variantId: string;
      side: HankySide;
      visibility?: 'private' | 'members_adult' | 'public_adult';
    }) => {
      if (!user) throw new Error('Sign in to choose a hanky signal.');
      const { error } = await untypedFrom('user_hanky_signals').upsert(
        {
          user_id: user.id,
          variant_id: variantId,
          side,
          visibility,
          consented_at: new Date().toISOString(),
          revoked_at: null,
        },
        { onConflict: 'user_id,variant_id' },
      );
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-hanky-signals', user?.id] }),
        ...MATCHING_QUERY_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ]);
    },
  });
}

export function useRevokeHankySignal() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (!user) throw new Error('Sign in to update a hanky signal.');
      const { error } = await untypedFrom('user_hanky_signals')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-hanky-signals', user?.id] }),
        ...MATCHING_QUERY_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ]);
    },
  });
}
