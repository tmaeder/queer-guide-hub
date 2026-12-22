/**
 * public.normalize_street_spelling (99991797979759) is the SQL twin of
 * expandStreetAbbreviation() in src/lib/streetAbbrev.ts. The trigger on venues
 * uses the SQL one; the backlog driver and its preview use the TS one. This
 * test runs every input the TS unit test uses (read from its source, so a new
 * case there becomes a parity case here) plus the extras below through both,
 * and fails on any difference in street or rule. It also checks the trigger.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandStreetAbbreviation } from '../streetAbbrev';

const ROOT = resolve(__dirname, '../../..');
const MIGRATION = resolve(ROOT, 'supabase/migrations/99991797979759_venue_street_spelling.sql');
const TS_TEST = resolve(__dirname, 'streetAbbrev.test.ts');

const DE = '00000000-0000-0000-0000-0000000000de';
const US = '00000000-0000-0000-0000-0000000000a1';
const FR = '00000000-0000-0000-0000-0000000000f1';

const EXTRAS: Array<[string, string]> = [
  ['  Oranienburger   Str. ', 'DE'],
  ['Kurfürstenstr.', 'DE'],
  ['Große Straße', 'AT'],
  ['Straßenbahnweg', 'DE'],
  ['Hauptstrasse', 'CH'],
  ['1str.', 'DE'],
  ['Str.', 'CH'],
  ['Main St.', 'us'],
  ['MAIN ST', 'US'],
  ['St', 'US'],
  ['N Pearl St NE', 'US'],
  ['Sainte-Catherine St E', 'CA'],
  ['Rue de Rivoli', 'FR'],
  ['Hauptstr.', ''],
  // Every US/CA street type, so a type dropped from one side fails here.
  ...[
    'St',
    'Ave',
    'Av',
    'Blvd',
    'Rd',
    'Dr',
    'Ln',
    'Pl',
    'Ct',
    'Hwy',
    'Pkwy',
    'Pky',
    'Sq',
    'Ter',
    'Cir',
    'Trl',
  ].map((t): [string, string] => [`Elm ${t}.`, 'US']),
];

function casesFromTsTest(): Array<[string, string]> {
  const src = readFileSync(TS_TEST, 'utf8');
  const out: Array<[string, string]> = [];
  for (const m of src.matchAll(/(?:expand|rule)\('((?:[^'\\]|\\.)*)',\s*'([A-Za-z]{0,2})'\)/g)) {
    out.push([m[1].replace(/\\'/g, "'"), m[2]]);
  }
  return out;
}

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create table public.countries (id uuid primary key, code text);
    insert into public.countries values ('${DE}', 'DE'), ('${US}', 'US'), ('${FR}', 'FR');
    create table public.venues (
      id serial primary key,
      street text,
      country_id uuid,
      enrichment_status jsonb
    );
  `);
  await db.exec(readFileSync(MIGRATION, 'utf8'));
});

afterAll(async () => {
  await db?.close();
});

describe('normalize_street_spelling matches expandStreetAbbreviation', () => {
  const fromTs = casesFromTsTest();

  it('reads the TS test cases (positive control)', () => {
    expect(fromTs.length).toBeGreaterThanOrEqual(40);
  });

  it('gives the same street and rule for every case', async () => {
    const diffs: string[] = [];
    for (const [street, cc] of [...fromTs, ...EXTRAS]) {
      const ts = expandStreetAbbreviation(street, cc);
      const { rows } = await db.query<{ street: string | null; rule: string | null }>(
        'select street, rule from public.normalize_street_spelling($1, $2)',
        [street, cc],
      );
      const sql = rows[0];
      const tsOut = ts ? `${ts.street} [${ts.rule}]` : 'null';
      const sqlOut = sql.street === null ? 'null' : `${sql.street} [${sql.rule}]`;
      if (tsOut !== sqlOut) diffs.push(`${cc} "${street}": ts=${tsOut} sql=${sqlOut}`);
    }
    expect(diffs).toEqual([]);
  });
});

describe('trg_venues_zz_street_spelling', () => {
  const insert = async (street: string | null, countryId: string | null) =>
    (
      await db.query<{ id: number; street: string | null; enrichment_status: unknown }>(
        'insert into public.venues (street, country_id) values ($1, $2) returning *',
        [street, countryId],
      )
    ).rows[0];

  it('rewrites the street on insert and records the old value', async () => {
    const row = await insert('Augsburger Straße', DE);
    expect(row.street).toBe('Augsburger Strasse');
    expect(row.enrichment_status).toMatchObject({
      street_abbrev: { rule: 'de:ss', from: 'Augsburger Straße' },
    });
  });

  it('rewrites on update and when the country arrives later', async () => {
    const row = await insert('Hauptstr.', null);
    expect(row.street).toBe('Hauptstr.');
    const { rows } = await db.query<{ street: string }>(
      'update public.venues set country_id = $1 where id = $2 returning street',
      [DE, row.id],
    );
    expect(rows[0].street).toBe('Hauptstrasse');
    const again = await db.query<{ street: string }>(
      "update public.venues set street = '13th St' , country_id = $1 where id = $2 returning street",
      [US, row.id],
    );
    expect(again.rows[0].street).toBe('13th Street');
  });

  it('leaves streets alone where no rule applies', async () => {
    expect((await insert('Rue de Rivoli', FR)).street).toBe('Rue de Rivoli');
    expect((await insert('Seestrasse', DE)).street).toBe('Seestrasse');
    const plain = await insert('Seestrasse', DE);
    expect(plain.enrichment_status).toBeNull();
  });
});
