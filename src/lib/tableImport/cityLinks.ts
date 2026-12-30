/**
 * An edited city or country NAME must move the linked record with it. Without
 * this the text says "Berlin" while the page stays filed under the old city.
 */
import type { ContentTypeConfig } from '@/types/cms';
import { untypedFrom } from '@/integrations/supabase/untyped';
import type { PlannedRow, RecordData } from './plan';

interface City {
  id: string;
  name: string;
  country_id: string | null;
}
interface Country {
  id: string;
  name: string;
  code: string;
}

const key = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLowerCase();

async function load<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not look up cities: ${error.message}`);
  return (data ?? []) as T[];
}

function needsLink(row: PlannedRow): boolean {
  return (
    row.action === 'update' &&
    ('city' in row.patch || 'country' in row.patch) &&
    !('city_id' in row.patch) &&
    !('country_id' in row.patch)
  );
}

export async function resolveCityLinks(
  config: ContentTypeConfig,
  rows: PlannedRow[],
): Promise<void> {
  const linked = config.fields.some((f) => f.name === 'city' && f.relatedFields?.city_id);
  const pending = linked ? rows.filter(needsLink) : [];
  if (!pending.length) return;
  const next = (row: PlannedRow): RecordData => ({ ...row.before, ...row.patch });
  const names = [...new Set(pending.map((r) => String(next(r).city ?? '').trim()).filter(Boolean))];
  const countries = await load<Country>(untypedFrom('countries').select('id,name,code'));
  const cities: City[] = [];
  for (let i = 0; i < names.length; i += 100)
    cities.push(
      ...(await load<City>(
        untypedFrom('cities')
          .select('id,name,country_id')
          .is('duplicate_of_id', null)
          .in('name', names.slice(i, i + 100)),
      )),
    );
  const fail = (row: PlannedRow, message: string) => {
    row.action = 'error';
    row.issues.push(message);
  };
  for (const row of pending) {
    const record = next(row);
    let countryId = row.before?.country_id as string | null | undefined;
    if ('country' in row.patch) {
      const wanted = key(record.country);
      const country = countries.find((c) => key(c.code) === wanted || key(c.name) === wanted);
      if (!country) {
        fail(
          row,
          `Country "${record.country ?? ''}" is unknown. Use its English name or ISO code.`,
        );
        continue;
      }
      countryId = country.id;
    }
    const matches = cities.filter(
      (c) => key(c.name) === key(record.city) && (!countryId || c.country_id === countryId),
    );
    if (matches.length !== 1) {
      // A record without a linked city may keep plain text; a linked one must
      // not end up named after one city and filed under another.
      if (matches.length || row.before?.city_id)
        fail(
          row,
          matches.length
            ? `City "${record.city}" exists more than once. Choose it in the CMS editor.`
            : `City "${record.city ?? ''}" was not found in this country. Check the English spelling or choose it in the CMS editor.`,
        );
      else if (countryId && countryId !== row.before?.country_id) row.patch.country_id = countryId;
      continue;
    }
    if (matches[0].id !== row.before?.city_id) row.patch.city_id = matches[0].id;
    if (matches[0].country_id && matches[0].country_id !== row.before?.country_id)
      row.patch.country_id = matches[0].country_id;
  }
}
