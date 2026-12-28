import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798489000_jev_public_city_link_receipts.sql',
  'utf8',
);
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
it('binds exact public venue receipt into the native leased recheck context and blocks protected records before projection', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private; create role anon; create role authenticated; create role service_role;
 create table admin_review_cases(id uuid primary key,item jsonb,review_member_count int,fingerprint text);
 create table review_queue(id uuid primary key,entity_id uuid,entity_type text,review_type text,status text,details jsonb);
 create table cities(id uuid primary key,country_id uuid,region_code text);
 create table venues(id uuid primary key,name text,city_id uuid,country_id uuid,state text,city text,latitude numeric,longitude numeric,safety_gated bool,gated_location_private bool,category text,duplicate_of_id uuid,review_status text,seo_indexable bool,closed_at timestamptz,closure_status text,updated_at timestamptz);
 create table venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_entity_id text,source_url text,payload_hash text,payload jsonb,last_seen_at timestamptz,is_primary bool);
 create function api_private.jev_record(p_table text,p_id uuid,p_lock bool) returns jsonb language plpgsql as $fn$
 declare r jsonb; begin execute format('select to_jsonb(t) from public.%I t where id=$1',p_table) into r using p_id;return r;end $fn$;
 create function api_private.jev_public_record(j jsonb) returns jsonb language sql as $$select j$$;
 create function api_private.jev_context(p_case uuid,p_lock boolean default false) returns jsonb language plpgsql as $fn$
 declare c public.admin_review_cases;q text;s jsonb;e jsonb;entity_table text;rawrel jsonb:='{}';rel jsonb;
 begin
 select * into c from public.admin_review_cases where id=p_case;q:=c.item->>'queue_type';entity_table:='venues';
 s:=api_private.jev_record('review_queue',(c.item->>'id')::uuid,p_lock);
 e:=api_private.jev_record(entity_table,nullif(c.item->>'entity_id','')::uuid,p_lock);
 select coalesce(jsonb_object_agg(key,case when key in('publisher_sources','category_source','translation_source') then value else api_private.jev_public_record(value) end),'{}') into rel from jsonb_each(rawrel);
 return jsonb_build_object('record',e,'related',rel,'input_hash',md5(jsonb_build_array(e,rawrel)::text));
 end $fn$;
 insert into cities values('${id(1)}','${id(2)}','DE-NW');
 insert into venues values('${id(3)}','Public Cinema','${id(1)}','${id(2)}','NRW','Old city',51.0,7.0,false,false,'bar',null,'approved',true,null,'open',now());
 insert into review_queue select '${id(4)}',v.id,'venue','city_link_conflict','pending',
 jsonb_build_object('reason','distant city','restricted',false,'hard_blocker',true,'evidence',md5(concat_ws('|',v.city_id,v.country_id,'distant city',v.state,v.city,c.region_code,null::text,v.latitude::float8,v.longitude::float8,v.safety_gated))) from venues v join cities c on c.id=v.city_id;
 insert into admin_review_cases select '${id(5)}',jsonb_build_object('id',q.id,'entity_id',q.entity_id,'queue_type','general-review','meta',jsonb_build_object('review_type','city_link_conflict','details',q.details)),1,'case-version' from review_queue q;
 insert into venue_sources values('${id(6)}','${id(3)}','spartacus','123','https://spartacus.gayguide.travel/goingout/de/city/123_PublicCinema',repeat('a',64),'{"normalized":{"name":"Public Cinema","location":{"city":"Verified city","address":"Public street 5"}}}',now(),true);`);
    await db.exec(migration);
    await db.exec(migration);
    const context = async () =>
      (
        await db.query<{
          value: { related: { venue_location_receipt: unknown }; input_hash: string };
        }>('select api_private.jev_context($1) value', [id(5)])
      ).rows[0].value;
    const first = await context();
    expect(first.related.venue_location_receipt).toMatchObject({
      venue_id: id(3),
      review_id: id(4),
      receipt_id: id(6),
      source_entity_id: '123',
    });
    const assertNoReceipt = async () =>
      expect((await context()).related.venue_location_receipt).toBeNull();
    for (const [change, undo] of [
      [
        "update venue_sources set source_slug='other'",
        "update venue_sources set source_slug='spartacus'",
      ],
      [
        "update venue_sources set source_entity_id='456'",
        "update venue_sources set source_entity_id='123'",
      ],
      [
        "update venue_sources set source_url='https://evil.example/goingout/de/city/123_PublicCinema'",
        "update venue_sources set source_url='https://spartacus.gayguide.travel/goingout/de/city/123_PublicCinema'",
      ],
      ["update venues set name='Different Cinema'", "update venues set name='Public Cinema'"],
      ['update venues set latitude=51.1', 'update venues set latitude=51.0'],
      [
        "update venue_sources set venue_id='" + id(7) + "'",
        "update venue_sources set venue_id='" + id(3) + "'",
      ],
    ]) {
      await db.exec(change);
      await assertNoReceipt();
      await db.exec(undo);
    }
    await db.exec("update venue_sources set payload_hash=repeat('b',64)");
    expect((await context()).input_hash).not.toBe(first.input_hash);
    await db.exec("update venues set updated_at=now()+interval '5 seconds'");
    expect((await context()).input_hash).not.toBe(first.input_hash);
    await db.exec(
      "insert into venue_sources select '" +
        id(8) +
        "',venue_id,source_slug,'789',replace(source_url,'123_','789_'),payload_hash,payload,last_seen_at,false from venue_sources",
    );
    await assertNoReceipt();
    await db.exec("delete from venue_sources where id='" + id(8) + "'");
    for (const [change, undo] of [
      ['update venues set safety_gated=true', 'update venues set safety_gated=false'],
      [
        'update venues set gated_location_private=true',
        'update venues set gated_location_private=false',
      ],
      ["update venues set category='cruising'", "update venues set category='bar'"],
      ['update venues set seo_indexable=false', 'update venues set seo_indexable=true'],
      [
        'update review_queue set details=details||\'{"restricted":true}\'',
        'update review_queue set details=details||\'{"restricted":false}\'',
      ],
      [
        'update review_queue set details=details||\'{"member_count":3}\'',
        "update review_queue set details=details-'member_count'",
      ],
      [
        'update admin_review_cases set review_member_count=2',
        'update admin_review_cases set review_member_count=1',
      ],
    ]) {
      await db.exec(change);
      expect(await context()).toMatchObject({
        blocker: 'protected_review',
        record: null,
        proposal: null,
        related: {},
        urls: [],
        candidates: [],
      });
      await db.exec(undo);
    }
    expect((await db.query('select count(*)::int n from venue_sources')).rows[0]).toEqual({ n: 1 });
    expect((await db.query('select status from review_queue')).rows[0]).toEqual({
      status: 'pending',
    });
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','api_private.jev_public_city_link_receipt(uuid,uuid,boolean)','execute') as allowed",
        )
      ).rows[0],
    ).toEqual({ allowed: false });
  } finally {
    await db.close();
  }
}, 30000);
