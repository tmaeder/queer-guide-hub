import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const patch = readFileSync(
  'supabase/migrations/99991798510012_review_venue_bundle_date_status.sql',
  'utf8',
);

it('adds only occurrence display fields and denies inactive bundle links while retaining rows', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create table public.events(
        id uuid primary key, start_date timestamptz, end_date timestamptz,
        timezone text, status text, date_status text, field_provenance jsonb
      );
      insert into public.events values
      ('00000000-0000-0000-0000-000000000001','2027-02-12 00:00Z','2027-02-13 00:00Z',
       'America/Vancouver','active','confirmed','{"start_date":{"precision":"day"},"private":"not returned"}'),
      ('00000000-0000-0000-0000-000000000002','2027-01-29 19:30Z',null,
       'Europe/Zurich','unconfirmed','confirmed','{}');
      create view api_private.review_venue_bundle_members as
      select id event_id,start_date,timezone,'venue'::text name_key,
      '00000000-0000-0000-0000-000000000003'::uuid city_id from public.events;
      create function public.get_admin_review_venue_bundle(p_name_key text,p_city_id uuid,p_search text default null)
      returns jsonb language plpgsql stable security definer set search_path='' as $fn$
      declare v_members jsonb;
      begin
        select coalesce(jsonb_agg(jsonb_build_object('event_id',m.event_id,'start_date',m.start_date,
   'timezone',m.timezone) order by m.event_id),'[]') into v_members
 from (select * from api_private.review_venue_bundle_members
  where name_key=p_name_key and city_id=p_city_id order by start_date,event_id limit 1000) m
 left join lateral (select null::text url) s on true;
        return v_members;
      end $fn$;
      create function public.decide_admin_review_venue_bundle(
        p_batch_id uuid,p_name_key text,p_city_id uuid,p_venue_id uuid,p_events jsonb)
      returns jsonb language plpgsql security definer set search_path='' as $fn$
      declare m record; prev public.events;
      begin
        select * into m from api_private.review_venue_bundle_members where event_id=(p_events->>0)::uuid;
   select * into strict prev from public.events where id=m.event_id;
        return jsonb_build_object('linked',prev.id);
      end $fn$;
      revoke all on function public.get_admin_review_venue_bundle(text,uuid,text) from public;
      revoke all on function public.decide_admin_review_venue_bundle(uuid,text,uuid,uuid,jsonb) from public;
    `);
    const read = async () => {
      const result = await db.query<{ members: Array<Record<string, unknown>> }>(
        "select public.get_admin_review_venue_bundle('venue','00000000-0000-0000-0000-000000000003',null) members",
      );
      return result.rows[0].members;
    };
    const membersBefore = await read();
    expect(membersBefore).toHaveLength(2);
    expect(membersBefore[0]).not.toHaveProperty('event_status');
    await db.exec(patch);
    const members = await read();
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({
      event_status: 'active',
      start_date_precision: 'day',
      date_status: 'confirmed',
    });
    expect(members[0]).not.toHaveProperty('field_provenance');
    expect(members[1]).toMatchObject({ event_status: 'unconfirmed' });
    const decide = (id: string) =>
      db.query('select public.decide_admin_review_venue_bundle(null,null,null,null,$1::jsonb)', [
        JSON.stringify([id]),
      ]);
    await expect(decide('00000000-0000-0000-0000-000000000001')).resolves.toBeDefined();
    await expect(decide('00000000-0000-0000-0000-000000000002')).rejects.toThrow(
      'Review the occurrence status',
    );
    await db.exec(patch);
    expect(await read()).toEqual(members);
  } finally {
    await db.close();
  }
}, 30_000);
