import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  CITY_PHOTO_SELECT,
  dedupeCityPhotos,
  type CityPhoto,
  type CityPhotoRow,
} from '@/components/home/subway/homeHeroImage';

export type { CityPhoto };

/**
 * Every usable photo linked to a city, one per source photo (see
 * `dedupeCityPhotos`). The query and the dedup are shared with the edge
 * preload for the homepage hero, which must pick the same photo.
 */
export function useCityPhotos(cityId: string | null | undefined) {
  return useQuery({
    queryKey: ['city-photos', cityId],
    enabled: !!cityId,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<CityPhoto[]> => {
      const { data, error } = await untypedFrom('image_asset_links')
        .select(CITY_PHOTO_SELECT)
        .eq('entity_type', 'city')
        .eq('entity_id', cityId!)
        .eq('image_assets.status', 'active')
        .eq('image_assets.is_flagged', false)
        .eq('image_assets.access_level', 'public')
        .in('image_assets.optimization_status', ['optimized', 'cdn_optimized'])
        .order('sort_order');
      if (error) throw error;
      return dedupeCityPhotos((data ?? []) as unknown as CityPhotoRow[]);
    },
  });
}
