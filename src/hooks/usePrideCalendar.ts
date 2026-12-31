import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { withLinkedCityNames } from '@/hooks/withLinkedCityNames';

export interface PrideCalendarEvent {
  id: string;
  slug: string;
  title: string;
  start_date: string;
  end_date: string | null;
  timezone?: string | null;
  date_status?: string | null;
  start_precision?: string | null;
  end_precision?: string | null;
  city: string | null;
  city_id: string | null;
  country: string | null;
  country_id: string | null;
  latitude: number | null;
  longitude: number | null;
  images: string[] | null;
  is_featured: boolean;
  verification_status: string;
  description: string | null;
  pride_subtypes: string[] | null;
}

interface UsePrideCalendarOptions {
  year: number;
  enabled?: boolean;
}

export function usePrideCalendar({ year, enabled = true }: UsePrideCalendarOptions) {
  return useQuery({
    queryKey: ['pride-calendar', year],
    enabled,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<PrideCalendarEvent[]> => {
      const start = `${year}-01-01T00:00:00Z`;
      const end = `${year + 1}-01-01T00:00:00Z`;
      const { data, error } = await supabase
        .from('events')
        .select(
          `id, slug, title, start_date, end_date, timezone, date_status,
           start_precision:field_provenance->start_date->>precision,
           end_precision:field_provenance->end_date->>precision,
           city, city_id, country, country_id, is_public, safety_gated, gated_location_private,
           latitude, longitude, images,
           is_featured, verification_status, description, pride_subtypes`,
        )
        .eq('event_type', 'pride')
        .eq('status', 'active')
        // Only umbrellas belong on the calendar. A programme child (a parade or
        // an afterparty typed `pride`) would otherwise show up as a second
        // "Pride" for the same city on the same weekend.
        .is('parent_event_id', null)
        .gte('start_date', start)
        .lt('start_date', end)
        .is('duplicate_of_id', null)
        .order('start_date', { ascending: true });

      if (error) throw error;
      return (await withLinkedCityNames(data ?? [])).map((row) => ({
        ...row,
        latitude: row.latitude == null ? null : Number(row.latitude),
        longitude: row.longitude == null ? null : Number(row.longitude),
      })) as PrideCalendarEvent[];
    },
  });
}
