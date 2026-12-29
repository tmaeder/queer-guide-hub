import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sql = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
const visibility = sql('99991797867442_list_content_bearing_cities');
const jobs = sql('99991797870529_geocode_events_and_prioritize_location_work');
const patch = sql('99991798550775_city_visibility_location_jobs');

it('preserves city membership, search and job transitions on venue moves', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema api_private; create schema realtime;
      create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$ select $$;
      create table api_private.review_inbox_dirty(source_key text,transaction_id xid8, primary key(source_key,transaction_id));
      create table api_private.cities_directory_changes(city_id uuid primary key, change_id serial);
      create table cities(id uuid primary key, slug text, shell_status text, seo_indexable boolean,
        description text, duplicate_of_id uuid, enrichment_status jsonb);
      create table search_documents(entity_type text,entity_id uuid);
      create function search_documents_index_cities(uuid) returns void language sql as
        $$insert into public.search_documents values ('city',$1)$$;
      create table events(city_id uuid, duplicate_of_id uuid);
      create table organizations(city_id uuid);
      create table venues(id uuid primary key, city_id uuid, country_id uuid, duplicate_of_id uuid,
        address text, postal_code text, latitude numeric, longitude numeric, timezone text, website text);
      create table entity_location_jobs(entity_table text,entity_id uuid,fingerprint text,status text default 'pending',
        attempts int default 0,next_attempt_at timestamptz,last_error text, updated_at timestamptz,priority int default 10,
        primary key(entity_table,entity_id));
      ${visibility.slice(0, visibility.indexOf('create or replace function api_private.record_city_directory_change'))}
      ${jobs.slice(jobs.indexOf('create or replace function public.entity_location_fingerprint'), jobs.indexOf('create trigger zz_location_enqueue'))}
      ${patch}
      ${patch}
      create trigger sync after update on venues referencing old table as old_content new table as new_content
        for each statement execute function api_private.sync_city_visibility_from_content();
      create trigger enqueue after update on venues for each row execute function public.enqueue_entity_location();
      insert into cities values (md5('a')::uuid,'a','real',true,'a'),(md5('b')::uuid,'b','real',true,'b');
      insert into api_private.cities_directory_members select id,true from cities;
      insert into venues values (md5('move')::uuid,md5('a')::uuid,md5('country')::uuid,null,'Street','123',1,2,'UTC');
      insert into venues values (md5('stay')::uuid,md5('a')::uuid);
      insert into entity_location_jobs(entity_table,entity_id,status,last_error) values
        ('venues',md5('move')::uuid,'error','retry'),('events',md5('move')::uuid,'error','retry');
      update venues set city_id=md5('b')::uuid where id=md5('move')::uuid;
    `);
    const rows = async (query: string) => (await db.query(query)).rows;
    expect(await rows('select source_key from api_private.review_inbox_dirty order by 1')).toEqual([
      { source_key: 'general-review' },
      { source_key: 'quality-city' },
    ]);
    expect(await rows('select * from api_private.cities_directory_changes')).toHaveLength(0);
    expect(
      await rows('select entity_table,status,last_error from entity_location_jobs order by 1'),
    ).toEqual([
      { entity_table: 'events', status: 'error', last_error: 'retry' },
      { entity_table: 'venues', status: 'done', last_error: null },
    ]);
    await db.exec(`
      insert into venues values (md5('extra')::uuid,md5('a')::uuid);
      update api_private.cities_directory_members set listed=false where city_id=md5('b')::uuid;
      update venues set city_id=md5('b')::uuid where id=md5('stay')::uuid;
    `);
    expect(
      await rows(
        "select listed from api_private.cities_directory_members where city_id=md5('b')::uuid",
      ),
    ).toEqual([{ listed: true }]);
    await db.exec("update venues set city_id=md5('b')::uuid where id=md5('extra')::uuid");
    const directory =
      'select slug,shell_status,listed from cities join api_private.cities_directory_members on city_id=id order by slug';
    expect(await rows(directory)).toEqual([
      { slug: 'a', shell_status: 'ghost', listed: false },
      { slug: 'b', shell_status: 'real', listed: true },
    ]);
    await db.exec(
      "update venues set city_id=md5('a')::uuid,postal_code=null where id=md5('move')::uuid",
    );
    expect(await rows(directory)).toEqual([
      { slug: 'a', shell_status: 'real', listed: true },
      { slug: 'b', shell_status: 'real', listed: true },
    ]);
    expect(
      await rows("select * from search_documents where entity_id=md5('a')::uuid"),
    ).toHaveLength(1);
    expect(
      await rows(
        "select status from entity_location_jobs where entity_table='venues' and entity_id=md5('move')::uuid",
      ),
    ).toEqual([{ status: 'pending' }]);
  } finally {
    await db.close();
  }
}, 30000);
