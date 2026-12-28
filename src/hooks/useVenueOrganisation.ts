import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

/** Either the linked organisation, or an unsaved one holding just this location. */
export type VenueEditorRecord =
  | { organisationId: string; draft?: undefined }
  | { organisationId: null; draft: Record<string, unknown> };

/**
 * What the CMS opens for a location. Opening never creates an organisation: an
 * unlinked location comes back as a draft, and the first save creates the
 * profile and applies the location edits in one transaction.
 */
export function useVenueOrganisation(venueId: string | null) {
  return useQuery({
    queryKey: ['venue-organisation', venueId],
    enabled: Boolean(venueId),
    // Read once per opening. After the first save the location is linked, and a
    // background refetch would swap the editor's record mid-edit.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async (): Promise<VenueEditorRecord> => {
      const { data, error } = await untypedRpc('cms_venue_editor_record', { p_venue_id: venueId });
      if (error) throw error;
      const record = data as { organisation_id?: unknown; draft?: unknown } | null;
      if (typeof record?.organisation_id === 'string')
        return { organisationId: record.organisation_id };
      if (record?.draft && typeof record.draft === 'object')
        return { organisationId: null, draft: record.draft as Record<string, unknown> };
      throw new Error('Could not resolve the organisation for this location.');
    },
  });
}
