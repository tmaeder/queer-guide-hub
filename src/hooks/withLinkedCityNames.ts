import { supabase } from '@/integrations/supabase/client';

type LinkedCityRow = {
  city?: string | null;
  city_id?: string | null;
  country_id?: string | null;
  is_public?: boolean | null;
  safety_gated?: boolean | null;
  gated_location_private?: boolean | null;
};

/** Only orthographic differences, not namesakes, uncertain aliases or new locations. */
function comparableName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .trim()
    .toLocaleLowerCase('en');
}

function eligible(
  row: LinkedCityRow,
): row is LinkedCityRow & { city: string; city_id: string; country_id: string } {
  return (
    row.is_public === true &&
    row.safety_gated === false &&
    row.gated_location_private === false &&
    Boolean(row.city_id && row.country_id && row.city?.trim())
  );
}

/** Prefer the canonical spelling of an already visible, ordinary linked city.
 * Never fill absent/hidden location text or override conflicting source names.
 */
export async function withLinkedCityNames<T extends LinkedCityRow>(rows: T[]): Promise<T[]> {
  const ids = [...new Set(rows.flatMap((row) => (eligible(row) ? [row.city_id] : [])))].slice(
    0,
    400,
  );
  if (ids.length === 0) return rows;
  const names = new Map<string, { name: string; country_id: string | null }>();
  const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
    ids.slice(i * 100, i * 100 + 100),
  );
  // Only fetch names/country of currently indexable canonical city directory entries.
  // Keep all original rows and order, even for missing or failed lookups.
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const { data, error } = await supabase
          .from('cities')
          .select('id,name,country_id')
          .in('id', batch)
          .eq('seo_indexable', true)
          .is('duplicate_of_id', null)
          .not('shell_status', 'in', '(ghost,merged)')
          .not('slug', 'is', null)
          .not('slug', 'like', 'tmp-%')
          .not('latitude', 'is', null)
          .not('longitude', 'is', null);
        if (error || !data) return;
        for (const city of data) names.set(city.id, city);
      } catch {
        // The public list stays usable on network failure; no city is guessed.
      }
    }),
  );
  return rows.map((row) => {
    if (!eligible(row)) return row;
    const linked = names.get(row.city_id);
    if (
      !linked?.name ||
      linked.country_id !== row.country_id ||
      comparableName(linked.name) !== comparableName(row.city)
    )
      return row;
    return { ...row, city: linked.name };
  });
}

type LinkedVenueRow = Omit<LinkedCityRow, 'is_public'> & { review_status?: string | null };

/** Venues have no `is_public`: only an approved venue counts as public. Same
 * guards otherwise (gated, private location, country, accent/case only). */
export async function withLinkedVenueCityNames<T extends LinkedVenueRow>(rows: T[]): Promise<T[]> {
  const named = await withLinkedCityNames(
    rows.map((row) => ({
      ...row,
      is_public: row.review_status === 'approved',
    })),
  );
  return named.map((row, i) =>
    row.city === rows[i].city ? rows[i] : { ...rows[i], city: row.city },
  );
}
