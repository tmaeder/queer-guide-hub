import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991798717484_sao_paulo_event_city_text.sql'),
  'utf8',
);
const first = '4659af11-2a5c-4d20-9276-e119b4a8bcf9';
const second = 'd655e340-c72c-4dac-8e4a-ec6ef7bf0db1';
const linked = '01111a29-40ee-4497-82e5-a1be74bf93ba';
const other = '00000000-0000-0000-0000-000000000001';

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create table public.cities (id uuid primary key, wikidata_qid text, name text);
    create table public.events (id uuid primary key, slug text, city_id uuid, city text,
      duplicate_of_id uuid, is_public boolean, safety_gated boolean, gated_location_private boolean,
      status text, review_status text, start_date timestamptz, marker text);
    insert into cities values ('${linked}', 'Q174', 'São Paulo');
    insert into events values
      ('${first}', 'high-carnival-festival-s-o-paulo-2027', '${linked}', 'Sao Paulo', null, true, false, false, 'active', 'approved', '2027-02-06T00:00:00Z', 'first'),
      ('${second}', 'komplexo-tempo-karnaval-sao-paulo-2027', '${linked}', 'Sao Paulo', null, true, false, false, 'active', 'approved', '2027-02-08T00:00:00Z', 'second'),
      ('${other}', 'another-public-event', '${linked}', 'Sao Paulo', null, true, false, false, 'active', 'approved', '2027-03-01T00:00:00Z', 'other');
  `);
  return db;
}

describe('São Paulo exact public event text once-only correction', () => {
  it('changes only the two approved row city strings and is idempotent', async () => {
    const db = await fixture();
    try {
      const before = (await db.query<{ row: Record<string, unknown> }>(
        'select to_jsonb(e) row from events e order by id',
      )).rows.map(({ row }) => row);
      await db.exec(migration);
      await db.exec(migration);
      const after = (await db.query<{ row: Record<string, unknown> }>(
        'select to_jsonb(e) row from events e order by id',
      )).rows.map(({ row }) => row);
      expect(after).toEqual(before.map((row) =>
        row.id === first || row.id === second ? { ...row, city: 'São Paulo' } : row,
      ));
    } finally { await db.close(); }
  }, 20000);
  it('refuses a target that became gated and leaves every event untouched', async () => {
    const db = await fixture();
    try {
      await db.exec(`update events set safety_gated=true where id='${second}'`);
      const before = (await db.query('select * from events order by id')).rows;
      await expect(db.exec(migration)).rejects.toThrow(/eligible public/);
      expect((await db.query('select * from events order by id')).rows).toEqual(before);
    } finally { await db.close(); }
  }, 20000);
  it('refuses a renamed or conflicting city identity instead of guessing', async () => {
    const db = await fixture();
    try {
      await db.exec(`update cities set name='Other city' where id='${linked}'`);
      const before = (await db.query('select * from events order by id')).rows;
      await expect(db.exec(migration)).rejects.toThrow(/eligible public/);
      expect((await db.query('select * from events order by id')).rows).toEqual(before);
    } finally { await db.close(); }
  }, 20000);
});
