import { useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export const STAMP_GROUPS = ['identity', 'place', 'contact', 'status'] as const;
export type StampGroup = (typeof STAMP_GROUPS)[number];
export type StampMethod = 'website' | 'phone' | 'email' | 'on_site' | 'other';

export interface StampGroupState {
  /** The values saved right now; exactly these are confirmed by a stamp. */
  current: Record<string, unknown>;
  stamp: {
    verified_at: string;
    method: StampMethod;
    note: string | null;
    source_url: string | null;
    verified_by: string | null;
  } | null;
  /** Stamped fields whose saved value is different today. */
  changed: string[];
}

export interface LocationStamp {
  fingerprint: string;
  gated: boolean;
  merged: boolean;
  city: string | null;
  country: string | null;
  groups: Record<StampGroup, StampGroupState>;
}

export interface SaveStampInput {
  groups: StampGroup[];
  fingerprint: string;
  method: StampMethod;
  note: string;
  sourceUrl: string;
}

/** Staff only. `version` is the record's updated_at, so a save in the form reloads the values. */
export function useLocationStamp(venueId: string, version: unknown) {
  const client = useQueryClient();
  const queryKey = ['location-stamp', venueId, version ?? null];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await untypedRpc<LocationStamp>('get_location_stamp', {
        p_venue_id: venueId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });

  const run = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await untypedRpc<LocationStamp>(fn, { p_venue_id: venueId, ...args });
    if (error) {
      // The values shown may be out of date; show the saved ones next to the message.
      await client.invalidateQueries({ queryKey });
      throw new Error(error.message);
    }
    client.setQueryData(queryKey, data);
  };

  return {
    ...query,
    save: (input: SaveStampInput) =>
      run('save_location_stamp', {
        p_groups: input.groups,
        p_fingerprint: input.fingerprint,
        p_method: input.method,
        p_note: input.note.trim() || null,
        p_source_url: input.sourceUrl.trim() || null,
      }),
    remove: (group: StampGroup) => run('remove_location_stamp', { p_group: group }),
  };
}

export interface LocationStampReport {
  recording: boolean;
  locations: number;
  fields: { field: string; automatic: number; by_people: number; accepted: number }[];
  recent: {
    id: number;
    venue_id: string;
    name: string;
    city: string | null;
    field: string;
    stamped_value: unknown;
    attempted_value: unknown;
    by_person: boolean;
    writer: string;
    hits: number;
    last_seen_at: string;
    accepted_at: string | null;
  }[];
}

export function useLocationStampReport() {
  return useQuery({
    queryKey: ['location-stamp-report'],
    queryFn: async () => {
      const { data, error } = await untypedRpc<LocationStampReport>('location_stamp_report', {
        p_limit: 100,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });
}
