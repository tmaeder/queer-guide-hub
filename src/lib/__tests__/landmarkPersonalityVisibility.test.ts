import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('hides draft and unreviewed memorial links even when reading the junction directly', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.geo_places(id uuid primary key, slug text, place_type text, duplicate_of_id uuid);
      create table public.geo_landmark_profiles(place_id uuid, needs_review boolean);
      create table public.personalities(id uuid primary key, wikidata_qid text, slug text,
        death_date date, visibility text, duplicate_of_id uuid);
      grant select on public.geo_places, public.geo_landmark_profiles, public.personalities to anon, authenticated;
      insert into public.geo_places values
        (gen_random_uuid(), 'a-conversation-with-oscar-wilde', 'landmark', null),
        (gen_random_uuid(), 'oscar-wilde-memorial-sculpture', 'landmark', null);
      insert into public.geo_landmark_profiles select id, slug = 'oscar-wilde-memorial-sculpture' from public.geo_places;
      insert into public.personalities(id, wikidata_qid, visibility) values (gen_random_uuid(), 'Q30875', 'draft');
    `);
    await db.exec(readFileSync('supabase/migrations/99991798827267_landmark_personalities.sql', 'utf8'));
    const links = () => db.query('select * from public.landmark_personalities');
    expect((await links()).rows).toHaveLength(2);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      expect((await links()).rows).toHaveLength(0);
      await db.exec(`reset role; update public.personalities set visibility = 'public'; set role ${role}`);
      expect((await links()).rows).toHaveLength(1);
      await db.exec("reset role; update public.personalities set visibility = 'draft'");
    }
  } finally {
    await db.close();
  }
}, 60_000);
