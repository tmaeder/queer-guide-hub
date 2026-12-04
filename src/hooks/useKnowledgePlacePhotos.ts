import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { KnowledgePlace } from './useKnowledgePlaces';

export type PlacePhoto = Pick<
  KnowledgePlace,
  'id' | 'image_url' | 'curated_image_url' | 'image_flagged' | 'image_metadata'
>;

export async function fetchKnowledgePlacePhotos(table: 'cities' | 'queer_villages', ids: string[]) {
  if (!ids.length) return [];
  const columns =
    table === 'cities'
      ? 'id,image_url,curated_image_url,image_flagged,image_metadata'
      : 'id,image_url,image_metadata';
  const { data, error } = await supabase
    .from(table)
    .select(columns)
    .in('id', ids.slice(0, 3))
    .is('duplicate_of_id', null);
  if (error) throw error;
  return (data ?? []) as unknown as PlacePhoto[];
}

export function useKnowledgePlacePhotos(table: 'cities' | 'queer_villages', ids: string[]) {
  const photoIds = [...new Set(ids)].slice(0, 3).sort();
  return useQuery({
    queryKey: ['knowledge-place-photos', table, photoIds],
    queryFn: () => fetchKnowledgePlacePhotos(table, photoIds),
    enabled: photoIds.length > 0,
    staleTime: 15 * 60 * 1000,
    retry: false,
  });
}
