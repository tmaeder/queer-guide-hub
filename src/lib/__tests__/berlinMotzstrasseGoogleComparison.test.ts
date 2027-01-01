import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRATION = '99991798824885_berlin_motzstrasse_google_comparison';
const sql = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);

const ROMEO = 'd2e0540e-6ee6-4ca0-a898-c098b74fc61c';
const EISENHERZ = 'c4739f33-fb12-4283-94f4-da98d6175d11';
const BUTCHEREI = 'db0354b9-26ad-44ea-bab9-2ee7ac598665';
const BERLIN = '5761c6c4-3ed6-4429-832b-025e508db544';
const MLOY_SLUG = 'mloy-concept-store-barcode-berlin';

let db: PGlite;
const rows = async (q: string) => (await db.query<Record<string, unknown>>(q)).rows;
const dump = async () =>
  Promise.all(
    [
      'select * from public.venues order by id',
      'select * from api_private.directory_decisions order by entity_id',
      'select * from public.entity_review_queue order by entity_id',
      'select * from public.unified_tag_assignments order by entity_id, tag_id',
    ].map(rows),
  );

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create schema api_private;
    create table public.cities (id uuid primary key, country_id uuid, duplicate_of_id uuid);
    create table public.unified_tags (id uuid primary key default gen_random_uuid(), slug text unique,
      status text default 'active', merged_into_id uuid);
    create table public.venues (id uuid primary key default gen_random_uuid(), slug text unique, name text,
      category text, address text, postal_code text, city text, city_id uuid, country text, country_id uuid,
      latitude numeric, longitude numeric, phone text, website text, description text, hours jsonb,
      amenities text[], tags text[], data_source text, duplicate_of_id uuid, created_at timestamptz default now());
    create table public.tag_suggestions (entity_id uuid, entity_type text, tag_id uuid, status text,
      reviewed_at timestamptz);
    create table public.unified_tag_assignments (tag_id uuid, entity_id uuid, entity_type text,
      assignment_source text, evidence jsonb, reviewed_at timestamptz, unique (tag_id, entity_id, entity_type));
    create table public.entity_review_queue (entity_type text, entity_id uuid, field text,
      proposed_value jsonb, citations jsonb, confidence numeric, model text, status text);
    create table public.review_queue (entity_type text, entity_id uuid, review_type text, status text,
      resolved_at timestamptz);
    create table api_private.directory_decisions (kind text, entity_id uuid, verdict text,
      evidence jsonb not null default '{}', locked boolean not null default false,
      revision integer not null default 1, checked_at timestamptz not null default now(),
      primary key (kind, entity_id));
    -- As in production: a new venue starts hidden.
    create function api_private.directory_intake() returns trigger language plpgsql as $q$
    begin
      insert into api_private.directory_decisions (kind, entity_id, verdict)
      values ('venue', new.id, 'unchecked') on conflict do nothing;
      return new;
    end $q$;
    create trigger directory_intake after insert on public.venues
      for each row execute function api_private.directory_intake();
    insert into public.cities values ('${BERLIN}', gen_random_uuid(), null);
    insert into public.unified_tags (slug) values ('trans-friendly'), ('queer-friendly');
    insert into public.venues (id, slug, name, category, address, city_id, amenities, tags) values
      ('${ROMEO}', 'romeo-und-romeo', 'Romeo und Romeo', 'cafe', 'Motzstr. 20, 10777 Berlin', '${BERLIN}',
       '{coffee,wifi}', '{cafe,gay-bar}'),
      ('${EISENHERZ}', 'eisenherz-x', 'Prinz Eisenherz Buchladen', 'shop', 'Motzstraße 23, 10777 Berlin',
       '${BERLIN}', null, null),
      ('${BUTCHEREI}', 'butcherei-x', 'Butcherei Lindinger', 'shop', 'Leather & Fetish Shops',
       '${BERLIN}', null, null);
    insert into public.review_queue values ('venue', '${EISENHERZ}', 'directory_evidence', 'pending', null);
  `);
}, 60_000);

afterEach(() => db?.close());

describe('Motzstraße venues compared with Google Maps', () => {
  it('completes Romeo, releases two venues, adds MLoY and is idempotent', async () => {
    await db.exec(sql);
    const [romeo] = await rows(`select * from public.venues where id = '${ROMEO}'`);
    expect(romeo).toMatchObject({ category: 'cafe', tags: ['cafe', 'gay-bar', 'trans-friendly'] });
    expect(romeo.amenities).toEqual([
      'beer',
      'cocktails',
      'coffee',
      'food-service',
      'full-bar',
      'outdoor-seating',
      'parking',
      'pets-allowed',
      'wifi',
    ]);
    const [butcherei] = await rows(`select address from public.venues where id = '${BUTCHEREI}'`);
    expect(butcherei.address).toBe('Motzstraße 18');
    const [mloy] = await rows(`select * from public.venues where slug = '${MLOY_SLUG}'`);
    expect(mloy).toMatchObject({
      category: 'shop',
      phone: '+493065013704',
      tags: ['shop', 'fashion', 'trans-friendly', 'queer-friendly'],
    });
    // No weekly slots: Thursday and Friday are unknown, not closed.
    expect(mloy.hours).not.toHaveProperty('regular');
    const visible = await rows(
      `select entity_id from api_private.directory_decisions where verdict = 'supported' and locked`,
    );
    expect(visible.map((v) => v.entity_id).sort()).toEqual([EISENHERZ, BUTCHEREI, mloy.id].sort());
    expect(await rows('select status from public.review_queue')).toEqual([{ status: 'resolved' }]);
    expect(await rows('select distinct status from public.entity_review_queue')).toEqual([
      { status: 'open' },
    ]);

    const before = await dump();
    await db.exec(sql);
    expect(await dump()).toEqual(before);
  });

  it('reuses a hidden MLoY row instead of adding a second one', async () => {
    await db.exec(`insert into public.venues (slug, name, phone, city_id)
      values ('mloy', 'MLoY', '+493065013704', '${BERLIN}')`);
    await db.exec(sql);
    expect(await rows(`select slug from public.venues where phone = '+493065013704'`)).toEqual([
      { slug: 'mloy' },
    ]);
  });

  it('applies the rest when the content identity guard refuses address and insert', async () => {
    await db.exec(`
      create function public.refuse() returns trigger language plpgsql as $q$
      begin raise unique_violation using message = 'Matching content already exists'; end $q$;
      create trigger z before insert or update of address on public.venues
        for each row execute function public.refuse();
    `);
    await db.exec(sql);
    expect(await rows(`select 1 from public.venues where slug = '${MLOY_SLUG}'`)).toEqual([]);
    expect(
      await rows(`select 1 as n from api_private.directory_decisions where verdict = 'supported'`),
    ).toHaveLength(2);
  });

  it('leaves an earlier locked admin decision and a corrected address alone', async () => {
    await db.exec(`
      update api_private.directory_decisions set verdict = 'unsupported', locked = true
        where entity_id = '${BUTCHEREI}';
      update public.venues set address = 'Motzstr. 18' where id = '${BUTCHEREI}';
    `);
    await db.exec(sql);
    expect(
      await rows(
        `select verdict from api_private.directory_decisions where entity_id = '${BUTCHEREI}'`,
      ),
    ).toEqual([{ verdict: 'unsupported' }]);
    expect(await rows(`select address from public.venues where id = '${BUTCHEREI}'`)).toEqual([
      { address: 'Motzstr. 18' },
    ]);
  });

  it('does nothing on an empty database', async () => {
    await db.exec('delete from public.venues; delete from public.cities;');
    await db.exec(sql);
    expect(await rows('select 1 from public.venues')).toEqual([]);
  });
});
