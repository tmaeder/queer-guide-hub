import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  CITY_PHOTOS_FILTERS,
  CITY_PHOTOS_SELECT,
  dedupeCityPhotos,
  type CityPhoto,
  type CityPhotoRow,
} from '@/lib/images/cityPhotos';

export type { CityPhoto };

/** Every usable photo linked to a city, one per source photo (see dedupeCityPhotos). */
export function useCityPhotos(cityId: string | null | undefined) {
  return useQuery({
    queryKey: ['city-photos', cityId],
    enabled: !!cityId,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<CityPhoto[]> => {
      let query = untypedFrom('image_asset_links')
        .select(CITY_PHOTOS_SELECT)
        .eq('entity_type', 'city')
        .eq('entity_id', cityId!);
      // Shared with the homepage hero preload (functions/_lib/homeHeroPreload.ts).
      for (const [column, operator, value] of CITY_PHOTOS_FILTERS) {
        query = query.filter(column, operator, value);
      }
      const { data, error } = await query.order('sort_order');
      if (error) throw error;
      return dedupeCityPhotos((data ?? []) as unknown as CityPhotoRow[]);
    },
  });
}
