import { supabase } from '@/integrations/supabase/client';

/**
 * Shows an event's linked city name instead of its stored `city` text.
 *
 * `events.city` is whatever the source wrote: 4,162 Zurich events say
 * "Zürich", others "Lodz", "COLUMBUS", "Sao Paulo", so one city appeared
 * under several spellings side by side. `cities.name` is the one spelling the
 * city page uses. Rows without a city_id, or a failed lookup, keep their text.
 */
export async function withLinkedCityNames<
  T extends { city?: string | null; city_id?: string | null },
>(rows: T[]): Promise<T[]> {
  const ids = [...new Set(rows.map((r) => r.city_id).filter((id): id is string => !!id))];
  if (ids.length === 0) return rows;
  const { data, error } = await supabase.from('cities').select('id, name').in('id', ids);
  if (error || !data) return rows;
  const names = new Map(data.map((c) => [c.id, c.name]));
  return rows.map((r) => {
    const name = r.city_id ? names.get(r.city_id) : undefined;
    return name ? { ...r, city: name } : r;
  });
}
