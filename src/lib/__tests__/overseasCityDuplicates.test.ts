/** The geocoder reports the parent state for overseas territories; the resolver must file cities under the territory. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const SQL = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_overseas_city_duplicates.sql'))!,
  ),
  'utf8',
);
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create function public.french_overseas_country_code(a numeric,b numeric) returns text language sql immutable as $$select 'MQ'$$;
    create function public.city_resolve_or_create(p_country_code text,p_lat numeric,p_lng numeric) returns text language plpgsql as $f$
    declare v_country_cc text := p_country_code; v_overseas text;
    begin
      IF v_country_cc = 'FR' THEN
        v_overseas := public.french_overseas_country_code(p_lat, p_lng);
        IF v_overseas IS NOT NULL THEN v_country_cc := v_overseas; END IF;
      END IF;
      return v_country_cc;
    end $f$;`);
  await db.exec(SQL.slice(0, SQL.indexOf('do $merge$')));
}, 60_000);
afterAll(() => db.close());

it.each([
  ['US', 18.4, -66.17, 'PR', 'Bayamón'],
  ['US', 18.31, -65.3, 'PR', 'Culebra'],
  ['US', 18.34, -64.93, 'VI', 'Charlotte Amalie'],
  ['US', 17.75, -64.69, 'VI', 'Christiansted'],
  ['NL', 12.52, -70.03, 'AW', 'Oranjestad'],
  ['NL', 18.04, -63.09, 'SX', 'Simpson Bay'],
  ['FI', 60.1, 19.94, 'AX', 'Mariehamn'],
  ['FR', 14.6, -61.07, 'MQ', 'Fort-de-France'],
  ['US', 27.55, -99.5, 'US', 'Laredo'],
  ['US', 21.3, -157.86, 'US', 'Honolulu'],
  ['NL', 52.37, 4.9, 'NL', 'Amsterdam'],
  ['FI', 60.45, 22.27, 'FI', 'Turku'],
  ['DO', 18.48, -69.9, 'DO', 'Santo Domingo'],
])('%s %d/%d is filed under %s (%s)', async (cc, lat, lng, want) => {
  const { rows } = await db.query<{ c: string }>(
    'select public.city_resolve_or_create($1,$2,$3) c',
    [cc, lat, lng],
  );
  expect(rows[0].c).toBe(want);
});

it('leaves both Niagara Falls alone', () => {
  expect(SQL.slice(SQL.indexOf('do $merge$'))).not.toContain('niagara');
});
