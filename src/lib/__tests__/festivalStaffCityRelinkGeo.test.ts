import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991798536546_festival_staff_city_relink_geo.sql',
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('clears only inherited old city coordinates and timezone during an explicit staff festival city relink', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create schema auth;
      create role anon;
      create role authenticated;
      create role service_role;
      create type public.app_role as enum ('admin','moderator','editor','user');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create function api_private.has_any_role_jwt(roles public.app_role[]) returns boolean
        language sql stable as $$
        select coalesce(nullif(current_setting('request.test.staff',true),'')::public.app_role = any(roles),false)
      $$;
      create table public.cities(id uuid primary key,country_id uuid,name text,name_en text,
        latitude numeric,longitude numeric,timezone text,shell_status text,duplicate_of_id uuid);
      create table public.festivals(id uuid primary key,city_id uuid,city text,country_id uuid,
        latitude double precision,longitude double precision,timezone text,merged_into_id uuid,
        listed boolean default true,description text default 'original');
      grant usage on schema auth,api_private to authenticated,service_role;
      grant select on public.cities to authenticated,service_role;
      grant select,update on public.festivals to authenticated,service_role;
      insert into public.cities values
        ('${id(1)}','${id(11)}','Charleston',null,39.49615,-88.17615,'America/Chicago','real',null),
        ('${id(2)}','${id(11)}','North Charleston','North Charleston',32.8546197,-79.9748103,'America/New_York','real',null),
        ('${id(3)}','${id(11)}','Ghost','Ghost',0,0,'America/New_York','ghost',null),
        ('${id(4)}','${id(11)}','Merged','Merged',0,0,'America/New_York','real','${id(2)}'),
        ('${id(5)}','${id(11)}','Unknown zone',null,0,0,null,'real',null),
        ('${id(6)}','${id(11)}','Invalid zone',null,0,0,'Not/A_Zone','real',null);
      insert into public.festivals(id,city_id,city,country_id,latitude,longitude,timezone)
        select ('ff000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
        '${id(1)}','Charleston','${id(11)}',39.49615,-88.17615,'America/Chicago'
        from generate_series(20,38) n;
      update public.festivals set latitude=39.496151 where id='${id(21)}';
      update public.festivals set timezone='America/Los_Angeles' where id='${id(22)}';
      update public.festivals set timezone=null where id='${id(23)}';
      update public.festivals set longitude=null where id='${id(24)}';
      update public.festivals set merged_into_id='${id(20)}' where id='${id(25)}';
      update public.festivals set city_id='${id(2)}',city='North Charleston' where id='${id(36)}';
      update public.festivals set city_id=null,city=null,timezone=null where id='${id(37)}';
      update public.festivals set timezone='' where id='${id(38)}';
    `);
    await db.exec(sql);
    await db.exec(sql);
    const relink = async (
      n: number,
      city = 2,
      name = 'North Charleston',
      country = 11,
      extra = '',
    ) =>
      db.exec(
        `update public.festivals set city_id='${id(city)}',city='${name}',country_id='${id(country)}'${extra} where id='${id(n)}'`,
      );
    const get = async (n: number) =>
      (
        await db.query(
          'select latitude,longitude,timezone,listed,description from public.festivals where id=$1',
          [id(n)],
        )
      ).rows[0];
    const inherited = {
      latitude: 39.49615,
      longitude: -88.17615,
      timezone: 'America/Chicago',
      listed: true,
      description: 'original',
    };
    await db.exec(
      `set role authenticated; select set_config('request.jwt.claim.sub','${id(99)}',false),set_config('request.test.staff','editor',false)`,
    );
    await relink(20);
    expect(await get(20)).toEqual({
      ...inherited,
      latitude: null,
      longitude: null,
      timezone: 'America/New_York',
    });
    await relink(21);
    expect(await get(21)).toEqual({
      ...inherited,
      latitude: 39.496151,
      timezone: 'America/New_York',
    });
    await relink(22);
    expect(await get(22)).toEqual({
      ...inherited,
      latitude: null,
      longitude: null,
      timezone: 'America/Los_Angeles',
    });
    await relink(23);
    expect(await get(23)).toEqual({
      ...inherited,
      latitude: null,
      longitude: null,
      timezone: 'America/New_York',
    });
    await relink(24);
    expect(await get(24)).toEqual({ ...inherited, longitude: null, timezone: 'America/New_York' });
    await relink(25);
    expect(await get(25)).toEqual(inherited); // merged brand untouched by derivation
    await relink(
      26,
      2,
      'North Charleston',
      11,
      ",latitude=32.8,longitude=-79.9,timezone='America/Denver'",
    );
    expect(await get(26)).toEqual({
      ...inherited,
      latitude: 32.8,
      longitude: -79.9,
      timezone: 'America/Denver',
    });
    await relink(27, 3, 'Ghost');
    await relink(28, 4, 'Merged');
    await relink(29, 2, 'Wrong city name');
    await relink(30, 2, 'North Charleston', 12);
    for (const n of [27, 28, 29, 30]) expect(await get(n)).toEqual(inherited);
    await relink(31, 5, 'Unknown zone');
    await relink(32, 6, 'Invalid zone');
    for (const n of [31, 32])
      expect(await get(n)).toEqual({
        ...inherited,
        latitude: null,
        longitude: null,
        timezone: null,
      });
    // Normal editor repair of a legacy row with the currently correct city
    // link needs no relink or round trip through a known-wrong city.
    await db.exec(
      `update public.festivals set latitude=null,longitude=null,timezone='America/New_York' where id='${id(36)}'`,
    );
    expect(await get(36)).toEqual({
      ...inherited,
      latitude: null,
      longitude: null,
      timezone: 'America/New_York',
    });
    await relink(37);
    expect(await get(37)).toEqual({ ...inherited, timezone: 'America/New_York' }); // no old city: no centroid claim
    await relink(38);
    expect(await get(38)).toEqual({
      ...inherited,
      latitude: null,
      longitude: null,
      timezone: 'America/New_York',
    });
    await db.exec(`select set_config('request.test.staff','user',false)`);
    await relink(33);
    expect(await get(33)).toEqual(inherited);
    await db.exec(`reset role; set role service_role`);
    await relink(34);
    expect(await get(34)).toEqual(inherited);
    await db.exec(
      `reset role; set role authenticated; select set_config('request.test.staff','admin',false)`,
    );
    await relink(35, 1, 'Charleston');
    expect(await get(35)).toEqual(inherited); // same city does not re-derive
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','api_private.festival_staff_city_relink_geo()','execute') as direct",
        )
      ).rows[0],
    ).toEqual({ direct: false });
  } finally {
    await db.close();
  }
}, 30000);

it('keeps source-backed stale legacy location corrections available in the normal festival editor', () => {
  const config = readFileSync('src/config/contentTypes/festival.ts', 'utf8');
  for (const [name, type] of [
    ['timezone', 'text'],
    ['latitude', 'number'],
    ['longitude', 'number'],
  ]) {
    const start = config.indexOf(`name: '${name}'`);
    expect(start).toBeGreaterThan(0);
    const block = config.slice(start, config.indexOf('},', start));
    expect(block).toContain(`type: '${type}'`);
    expect(block).toContain("group: 'location'");
    expect(block).not.toMatch(/(?:hidden|readOnly|virtual): true/);
  }
  expect(config).toContain('Clear both coordinates for a city-only brand.');
});

