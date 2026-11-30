import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';

export interface VenueCoverCredit {
  url: string;
  attribution: string | null;
  license: string | null;
  source: string | null;
}

/**
 * Credit for the venue's linked cover photo, if it has one. Commons licences
 * require the author on the page; `venue-imagery` puts it on the asset, and
 * approval links that asset as the venue's cover.
 */
export function useVenueCoverCredit(venueId: string | null | undefined) {
  return useQuery({
    queryKey: ['venue-cover-credit', venueId],
    enabled: !!venueId,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<VenueCoverCredit | null> => {
      const { data, error } = await untypedFrom('image_asset_links')
        .select('image_assets!inner(url, attribution, license, source)')
        .eq('entity_type', 'venue')
        .eq('entity_id', venueId!)
        .eq('role', 'cover')
        .limit(1);
      if (error) throw error;
      const a = (data?.[0] as unknown as { image_assets: VenueCoverCredit } | undefined)?.image_assets;
      return a?.url ? a : null;
    },
  });
}
