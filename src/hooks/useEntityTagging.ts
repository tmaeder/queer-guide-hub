import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export type TaggedEntityType = 'event' | 'venue' | 'organization';
export type TagFacet = 'activity' | 'kink' | 'audience' | 'service' | 'feature';
export interface EntityTag {
  tag_id: string;
  slug: string;
  name: string;
  facet: TagFacet;
  context: string | null;
  is_adult: boolean;
}
export interface EntityTagOption extends Omit<EntityTag, 'tag_id' | 'context'> {
  entity_count: number;
}

export function useEntityTagFacets(type: TaggedEntityType, id: string) {
  return useQuery({
    queryKey: ['entity-tag-facets', type, id],
    enabled: Boolean(id),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await untypedRpc('get_entity_tag_facets', {
        p_entity_type: type,
        p_entity_id: id,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as EntityTag[];
    },
  });
}

export function useEntityTagOptions(type: TaggedEntityType, facet?: TagFacet) {
  return useQuery({
    queryKey: ['entity-tag-options', type, facet ?? 'all'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await untypedRpc('entity_tag_options', {
        p_entity_type: type,
        p_facet: facet ?? null,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as EntityTagOption[];
    },
  });
}
