import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('preserves only reviewed location transitions on matching service imports', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create role service_role;
      create role anon;
      create role authenticated;
      grant usage on schema api_private to service_role;
      create table review_queue(entity_id uuid,entity_type text,status text,review_type text,details jsonb);
      create table hotels(id uuid,city_id uuid,city text,state text,postal_code text,address text,
        latitude numeric,longitude numeric,data_source text,safety_gated boolean,duplicate_of_id uuid);
      create table venues(like hotels,organization_id uuid,city_raw text);
      create table organizations(like hotels,primary_venue_id uuid,city_raw text);
      create table events(like hotels,city_raw text);
      grant select on review_queue to service_role;
      grant select, update on hotels to service_role;
    `);
    await db.exec(
      readFileSync('supabase/migrations/20270101113019_protect_reviewed_miches_links.sql', 'utf8'),
    );
    await db.exec(`
      insert into hotels(id,city_id,city,state,postal_code,data_source,safety_gated)
        values(gen_random_uuid(),gen_random_uuid(),'Town','Region','12345','bareinspiration',false);
      insert into review_queue select id,'hotel','resolved','city_link_conflict',
        jsonb_build_object('verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('hotels',to_jsonb(h)) || ':' ||
          api_private.reviewed_location_key('hotels',to_jsonb(h)||'{"state":"Wrong","postal_code":"00000"}'::jsonb)))
        from hotels h;
      set role service_role;
      update hotels set state='Wrong', postal_code='00000';
    `);
    expect((await db.query('select state, postal_code from hotels')).rows).toEqual([
      { state: 'Region', postal_code: '12345' },
    ]);
    await db.exec("update hotels set state='Wrong', postal_code='00000', address='New evidence'");
    expect((await db.query('select state from hotels')).rows).toEqual([{ state: 'Wrong' }]);
  } finally {
    await db.close();
  }
}, 90000);
