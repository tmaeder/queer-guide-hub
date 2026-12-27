import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { isOpenNow } from '@/utils/openingHours';

const MIGRATION = '99991798371900_essen_gentlem_man_moviethek_divine';
const sql = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);

const GENTLEM = '3b28f9c9-beb9-4cee-819e-b8ba65ac8175';
const MAN = 'c3486c27-ba1f-4b52-addc-e6a13bca53c3';
const DIVINE = '202c4ecd-a418-40e7-bf92-9c8947f96420';

type Row = {
  name: string;
  category: string;
  instagram: string | null;
  hours: Record<string, unknown> | null;
  amenities: string[];
};

let db: PGlite;
const venue = async (id: string) =>
  (await db.query<Row>('select * from public.venues where id = $1', [id])).rows[0];

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create table public.venues (id uuid primary key, name text, category text, instagram text,
      hours jsonb, amenities text[], duplicate_of_id uuid);
    create table public.entity_review_queue (entity_type text, entity_id uuid, field text,
      proposed_value jsonb, citations jsonb, confidence numeric, model text, status text);
    insert into public.venues (id, name, category, hours) values
      ('${GENTLEM}', 'Gentle M', 'bar', '{"source":"spartacus"}'),
      ('${MAN}', 'Man Moviethek', 'shop', '{"source":"spartacus"}'),
      ('${DIVINE}', 'DIVINE Bar', 'bar', null);
  `);
});

describe('Essen venues compared with Google Maps', () => {
  it('stores hours the site can evaluate, including past midnight and the closed Monday', async () => {
    await db.exec(sql);
    const gentlem = await venue(GENTLEM);
    const man = await venue(MAN);
    const at = (iso: string) => new Date(iso); // local time; 2026-12-28 is a Monday

    expect(isOpenNow(gentlem.hours, at('2026-12-27T23:50:00'))).toBe(true);
    expect(isOpenNow(gentlem.hours, at('2026-12-28T00:10:00'))).toBe(false);
    expect(isOpenNow(gentlem.hours, at('2026-12-29T00:30:00'))).toBe(true);
    expect(isOpenNow(man.hours, at('2026-12-28T00:30:00'))).toBe(true);
    expect(isOpenNow(man.hours, at('2026-12-28T15:00:00'))).toBe(false);
    expect(isOpenNow(man.hours, at('2026-12-27T13:00:00'))).toBe(false);
    expect((await venue(DIVINE)).hours).toBeNull();
  });

  it('queues accessibility claims and changes nothing on a re-run', async () => {
    await db.exec(sql);
    const before = [await venue(GENTLEM), await venue(MAN), await venue(DIVINE)];
    expect(before[0].name).toBe('gentleM');
    expect(before[1].category).toBe('bar');
    expect(before[2].amenities).toEqual(['drag-shows', 'karaoke']);
    await db.exec(sql);
    expect([await venue(GENTLEM), await venue(MAN), await venue(DIVINE)]).toEqual(before);
    const q = await db.query('select status from public.entity_review_queue');
    expect(q.rows).toEqual([{ status: 'open' }, { status: 'open' }]);
  });

  it('keeps later edits', async () => {
    await db.exec(`
      update public.venues set name = 'gentleM Bar', instagram = 'x', hours = '{"source":"website"}' where id = '${GENTLEM}';
      update public.venues set category = 'club' where id = '${MAN}';
    `);
    await db.exec(sql);
    expect(await venue(GENTLEM)).toMatchObject({
      name: 'gentleM Bar',
      instagram: 'x',
      hours: { source: 'website' },
    });
    expect((await venue(MAN)).category).toBe('club');
  });
});
