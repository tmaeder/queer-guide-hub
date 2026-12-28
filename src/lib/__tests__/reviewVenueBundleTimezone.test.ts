import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('validates bulk venue drafts against exact timezone names, including cache misses', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create role anon; create role authenticated; create role service_role;
      create table events(id uuid,city_id uuid,country_id uuid,city text,country text,
        postal_code text,address text,venue_name text,timezone text,latitude numeric,longitude numeric);
      create table cities(id uuid,duplicate_of_id uuid,country_id uuid,name text,timezone text);
      create table countries(id uuid,code text);
      insert into cities values (md5('city')::uuid,null,null,'London','Europe/London');
      insert into events(id,city_id) select gen_random_uuid(),md5('city')::uuid from generate_series(1,96);
    `);
    await db.exec(
      readFileSync('supabase/migrations/99991798447981_review_venue_timezone_lookup.sql', 'utf8'),
    );
    const draft = (timezone: string) =>
      db.query(
        `select (api_private.review_event_location_draft(e,jsonb_build_object('timezone',$1::text))).timezone from events e limit 1`,
        [timezone],
      );
    expect(
      (
        await db.query(`select count(*)::int as n from events e
      where (api_private.review_event_location_draft(e,'{}')).timezone='Europe/London'`)
      ).rows,
    ).toEqual([{ n: 96 }]);
    expect(
      (
        await db.query(
          "select has_table_privilege('authenticated','api_private.review_timezone_names','SELECT') as visible",
        )
      ).rows,
    ).toEqual([{ visible: false }]);
    await expect(draft('utc')).rejects.toThrow('Choose a valid timezone');
    await expect(draft('+03:00')).rejects.toThrow('Choose a valid timezone');
    // Simulate timezone data changing after deployment.
    await db.exec(`drop materialized view api_private.review_timezone_names;
      create table api_private.review_timezone_names(name text);
      insert into api_private.review_timezone_names values ('Missing/Zone');`);
    expect((await draft('UTC')).rows).toEqual([{ timezone: 'UTC' }]);
    await expect(draft('Missing/Zone')).rejects.toThrow('Choose a valid timezone');
  } finally {
    await db.close();
  }
}, 30000);
