import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798450610_country_description_legal_years.sql',
  'utf8',
);

it('corrects the legal year in text and translations and touches nothing else', async () => {
  const db = new PGlite();
  await db.exec(`create table countries(code text, duplicate_of_id uuid, description text,
      editorial_long text, description_i18n jsonb, editorial_hook text);
    insert into countries(code, duplicate_of_id, description, editorial_long, description_i18n) values
      ('NA', null, 'Founded 1990. Same-sex activity has been legal since 1990, but unions are not.',
        'Same-sex activity has been legal since 1990.',
        '{"de":"Handlungen sind seit 1990 legal.","es":"En 1990 y 1990.","fr":"Rien."}'),
      ('GQ', null, 'A country where same-sex activity has been legal since 1992, but.', null, '{}'),
      ('AD', null, 'Edited by hand: marriage since 2023.', null, null),
      ('CH', null, 'Available since 1 July 2022, following the 2021 referendum.', null, '{}');`);
  // The migration runs in one transaction; a second run must change nothing.
  await db.exec(`begin; ${migration} commit;`);
  const read = async () =>
    (await db.query<Record<string, unknown>>('select * from countries order by code')).rows;
  const first = await read();
  await db.exec(`begin; ${migration} commit;`);
  expect(await read()).toEqual(first);

  const row = (code: string) => first.find((r) => r.code === code)!;
  expect(row('NA').description).toBe(
    'Founded 1990. Same-sex activity has been legal since 2024, but unions are not.',
  );
  expect(row('NA').editorial_long).toBe('Same-sex activity has been legal since 2024.');
  // Two years in one text: which one is the law's is not decidable here.
  expect(row('NA').description_i18n).toEqual({
    de: 'Handlungen sind seit 2024 legal.',
    es: 'En 1990 y 1990.',
    fr: 'Rien.',
  });
  // The old text called this "some level of legal protection".
  expect(row('GQ').description).toMatch(/^Equatorial Guinea has no general law .* torture /);
  expect(row('GQ').editorial_long).toBeNull();
  expect(row('GQ').editorial_hook).toBe(
    'No general law against same-sex activity, but documented detention and torture',
  );
  expect(row('AD').description).toBe('Edited by hand: marriage since 2023.');
  expect(row('CH').description).toContain('2021 referendum');
  await db.close();
});
