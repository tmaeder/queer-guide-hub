import { untypedRpc } from '@/integrations/supabase/untyped';

/** member_locations reads at most this many ids per call. */
const CHUNK = 200;

/**
 * City and country per member, only for members who share their location with the
 * viewer (privacy_settings.location_visibility, applied in the database). Never throws:
 * the location is a detail on a card, so a failure must not take the list down with it.
 */
export async function fetchMemberLocations(userIds: string[]): Promise<Map<string, string>> {
  const byId = new Map<string, string>();
  const chunks: string[][] = [];
  for (let i = 0; i < userIds.length; i += CHUNK) chunks.push(userIds.slice(i, i + CHUNK));
  await Promise.all(
    chunks.map(async (ids) => {
      try {
        const { data } = await untypedRpc<{ user_id: string; location: string }[]>(
          'member_locations',
          { p_user_ids: ids },
        );
        for (const row of data ?? []) byId.set(row.user_id, row.location);
      } catch {
        // Leave these members without a location.
      }
    }),
  );
  return byId;
}

/** Ids of members whose location contains the text and is visible to the viewer. */
export function memberIdsByLocation(query: string) {
  return untypedRpc<string[]>('member_ids_by_location', { p_query: query });
}
