import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const db = new PGlite();
const original = readFileSync(
  join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261231120620_entity_email_lockdown_fk_relationships.sql',
  ),
  'utf8',
);
const relations = [
  ['venues', 'cities', 'city_id'],
  ['venues', 'countries', 'country_id'],
  ['venues', 'queer_villages', 'queer_village_id'],
  ['organizations', 'cities', 'city_id'],
  ['organizations', 'countries', 'country_id'],
  ['hotels', 'cities', 'city_id'],
  ['hotels', 'countries', 'country_id'],
  ['hotels', 'queer_villages', 'queer_village_id'],
] as const;
const rows = () =>
  db.query(
    'SELECT (SELECT jsonb_agg(to_jsonb(v) ORDER BY id) FROM venues v) AS v,' +
      '(SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM organizations o) AS o,' +
      '(SELECT jsonb_agg(to_jsonb(h) ORDER BY id) FROM hotels h) AS h',
  );
let prior: Awaited<ReturnType<typeof rows>>;
beforeAll(async () => {
  await db.exec(`
    CREATE ROLE authenticated;
    CREATE TABLE public.cities(id int PRIMARY KEY);
    CREATE TABLE public.countries(id int PRIMARY KEY);
    CREATE TABLE public.queer_villages(id int PRIMARY KEY);
    CREATE TABLE public.venues(id int PRIMARY KEY, city_id int, country_id int, queer_village_id int, email text);
    CREATE TABLE public.organizations(id int PRIMARY KEY, city_id int, country_id int, email text);
    CREATE TABLE public.hotels(id int PRIMARY KEY, city_id int, country_id int, queer_village_id int, email text);
    INSERT INTO cities VALUES(1); INSERT INTO countries VALUES(1); INSERT INTO queer_villages VALUES(1);
    INSERT INTO venues VALUES(1,1,1,1,'synthetic@example.invalid'),(2,999,999,999,NULL);
    INSERT INTO organizations VALUES(1,1,1,'synthetic@example.invalid'),(2,999,999,NULL);
    INSERT INTO hotels VALUES(1,1,1,1,'synthetic@example.invalid'),(2,999,999,999,NULL);
    GRANT SELECT(id,city_id,country_id,queer_village_id) ON venues,hotels TO authenticated;
    GRANT SELECT(id,city_id,country_id) ON organizations TO authenticated;
  `);
  for (const [parent, target, field] of relations) {
    await db.exec(`CREATE FUNCTION public.${target}(public.${parent}) RETURNS SETOF public.${target}
       LANGUAGE sql STABLE AS $$ SELECT * FROM public.${target} WHERE id=$1.${field} $$;`);
  }
  await db.exec(`
    CREATE FUNCTION public.venues(public.cities) RETURNS SETOF public.venues
      LANGUAGE sql STABLE AS $$ SELECT * FROM public.venues WHERE city_id=$1.id $$;
    CREATE FUNCTION public.venues(public.queer_villages) RETURNS SETOF public.venues
      LANGUAGE sql STABLE AS $$ SELECT * FROM public.venues WHERE queer_village_id=$1.id $$;
  `);
  prior = await rows();
  await db.exec('BEGIN;\n' + original + '\nCOMMIT;');
}, 20000);
afterAll(() => db.close());

describe('already-applied historical email relationship source', () => {
  it('restores eight NOT VALID relationships without changing existing rows', async () => {
    expect((await rows()).rows).toEqual(prior.rows);
    const fks = (
      await db.query<{ conname: string; convalidated: boolean }>(
        "SELECT conname,convalidated FROM pg_constraint WHERE contype='f' ORDER BY conname",
      )
    ).rows;
    expect(fks.map((r) => r.conname).sort()).toEqual(
      relations.map(([p, t, f]) => p + '_' + f + '_' + t + '_fkey').sort(),
    );
    expect(fks.every((r) => r.convalidated === false)).toBe(true);
  });
  it('checks every new foreign-key write and removes ten conflicting functions', async () => {
    for (const [p, t, f] of relations) {
      const res = await db.query('select to_regprocedure($1) as fn', [
        'public.' + t + '(public.' + p + ')',
      ]);
      expect(res.rows).toEqual([{ fn: null }]);
      await expect(
        db.exec(`UPDATE ${p} SET ${f}=998 WHERE id=1`),
      ).rejects.toMatchObject({ code: '23503' });
    }
    for (const n of ['cities', 'queer_villages']) {
      const res = await db.query('select to_regprocedure($1) as fn', [
        'public.venues(public.' + n + ')',
      ]);
      expect(res.rows).toEqual([{ fn: null }]);
    }
  });
  it('does not restore access to protected email columns', async () => {
    for (const t of ['venues', 'organizations', 'hotels']) {
      const res = await db.query(
        "select has_column_privilege('authenticated',$1,'email','SELECT') AS allowed",
        [t],
      );
      expect(res.rows).toEqual([{ allowed: false }]);
    }
  });
});
