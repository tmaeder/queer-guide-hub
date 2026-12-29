import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { resolve } from 'node:path';

const migration = readFileSync(
  resolve(
    process.cwd(),
    'supabase/migrations/99991798536550_city_translation_profile_parity_receipt_recovery.sql',
  ),
  'utf8',
);

it('restores the public view stale-translation rule without changing ACLs', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
create table public.city_fixture(
 id int primary key, seo_indexable boolean, description_i18n jsonb,
 field_provenance jsonb, current_description_hash text
);
insert into public.city_fixture values
(1,true,'{"de":"translated"}','{"description_i18n":{"source_hash":"now"}}','now'),
(2,true,'{"de":"translated"}','{"description":{"source_hash":"now"}}','now'),
(3,true,'{"de":"translated"}','{"description_i18n":{"source_hash":"old"}}','now'),
(4,true,'{"de":"translated"}','{}','now'),
(5,true,'{}','{}','now'),
(6,false,'{"de":"translated"}','{}','now'),
(7,true,'{"de":"translated"}','{"description_i18n":{"checked_hash":"now"}}','now');
create view public.city_quality_profile as select f.id,
 case when f.seo_indexable and f.description_i18n <> '{}'::jsonb
 and COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash
 and COALESCE((f.field_provenance -> 'description_i18n'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash
 then 'CITY_TRANSLATION_STALE'::text else null end warning
 from public.city_fixture f;
create function public._city_quality_full_profile() returns table(id int, warning text)
 language sql stable set search_path to public, pg_temp as $fn$
 select f.id, case when f.seo_indexable and f.description_i18n <> '{}'::jsonb
 AND COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash THEN 'CITY_TRANSLATION_STALE'::text else null end
 from public.city_fixture f;
 $fn$;
revoke execute on function public._city_quality_full_profile() from public;
`);
    const rows = async (name: string) =>
      (
        await db.query<{ id: number; warning: string | null }>(
          `select id,warning from ${name} order by id`,
        )
      ).rows;
    expect((await rows('public._city_quality_full_profile()'))[0].warning).toBe(
      'CITY_TRANSLATION_STALE',
    );
    const acl = async () =>
      (
        await db.query<{ acl: string }>(
          "select proacl::text acl from pg_proc where oid='public._city_quality_full_profile()'::regprocedure",
        )
      ).rows[0].acl;
    const oldAcl = await acl();
    const expected = await rows('public.city_quality_profile');
    expect(expected.filter((r) => r.warning).map((r) => r.id)).toEqual([3, 4, 7]);
    await db.exec(migration);
    expect(await rows('public._city_quality_full_profile()')).toEqual(expected);
    await db.exec(migration);
    expect(await rows('public._city_quality_full_profile()')).toEqual(expected);
    expect(await acl()).toBe(oldAcl);
  } finally {
    await db.close();
  }
}, 30_000);
