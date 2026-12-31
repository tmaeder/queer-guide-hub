import { supabase } from '@/integrations/supabase/client';
import { withLinkedCityNames } from '@/hooks/withLinkedCityNames';

/** City line for events known only by id (recommendation rails, whose search
 * metadata carries text like "8005 Zürich"): the event's own city, through the
 * same guards. Events the reader cannot load are simply absent. */
export async function linkedEventCities(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)].slice(0, 100);
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  try {
    const { data, error } = await supabase
      .from('events')
      .select('id, city, city_id, country_id, is_public, safety_gated, gated_location_private')
      .in('id', unique);
    if (error || !data) return out;
    for (const row of await withLinkedCityNames(data)) if (row.city) out.set(row.id, row.city);
  } catch {
    // Rail keeps its own text on failure.
  }
  return out;
}
