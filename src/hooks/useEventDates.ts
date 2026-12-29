import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { TimedEvent } from '@/lib/eventTiming';

export type EventDateRow = TimedEvent & {
  id: string;
  duplicate_of_id?: string | null;
  date_status?: string | null;
  start_date_precision?: string | null;
  start_time_status?: string | null;
  end_date_precision?: string | null;
  schedule_source?: string | null;
  schedule_kind?: string | null;
};

/**
 * Start/end/status for a handful of event ids. Recommendation hits from the
 * search worker carry no dates, so a "Where to next?" card for one occurrence
 * of a recurring night read exactly like every other occurrence. They are also
 * cached and indexed, so `duplicate_of_id` tells which of them were merged since.
 */
export function useEventDates(ids: string[]) {
  const key = [...ids].sort().join(',');
  return useQuery({
    queryKey: ['event-dates', key],
    enabled: ids.length > 0,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<Map<string, EventDateRow>> => {
      const { data, error } = await supabase
        .from('events')
        .select(
          'id,start_date,end_date,timezone,status,liveness_status,duplicate_of_id,date_status,start_date_precision:field_provenance->start_date->>precision,start_time_status:field_provenance->start_date->>time_status,end_date_precision:field_provenance->end_date->>precision,schedule_source:schedule->>source,schedule_kind:schedule->>kind',
        )
        .in('id', ids);
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.id, r as EventDateRow]));
    },
  });
}
