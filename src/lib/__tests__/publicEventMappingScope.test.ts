import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  cityMappingBlockReason,
  publicEventMappingDetails,
} from '../../components/admin/review-workspace/cityMappingScope';
import type { ReviewItem } from '../../hooks/useAdminReview';

const migration = readFileSync(
  'supabase/migrations/99991798510009_public_event_mapping_scope.sql',
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('checks exact original public mapping members without mutating records, and refuses stale terminal decisions', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;create schema auth;
      create role anon;create role authenticated;
      create type public.app_role as enum('admin','editor');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('request.test.role',true)=$1::text$$;
      create function public.resolve_region_code(text,text) returns text language sql immutable as $$select case $2 when 'New York' then 'US-NY' when 'New Jersey' then 'US-NJ' end$$;
      create function public.geo_subdivision_root(text) returns text language sql immutable as $$select $1$$;
      create function api_private.city_link_gaycities_capital_hint_ambiguous(uuid) returns boolean language sql immutable as $$select false$$;
      create table public.countries(id uuid primary key,code text);
      create table public.cities(id uuid primary key,country_id uuid,name text,region_name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,field_provenance jsonb);
      create table public.events(id uuid primary key,city_id uuid,country_id uuid,state text,city text,city_raw text,venue_id uuid,address text,venue_name text,latitude numeric,longitude numeric,data_source text,is_public boolean,safety_gated boolean,gated_location_private boolean,duplicate_of_id uuid,title text default 'Event');
      create table public.review_queue(id uuid primary key,entity_type text,entity_id uuid,review_type text,details jsonb,status text default 'pending',resolved_by uuid,resolved_at timestamptz);
      insert into public.countries values('${id(1)}','US');
      insert into public.cities values
       ('${id(2)}','${id(1)}','Long Island','New York','US-NY',40.1,-73.2,null,'{"city_place_audit":{"status":"reference_only"}}'),
       ('${id(3)}','${id(1)}','Correct city','New York','US-NY',40.2,-73.3,null,'{}'),
       ('${id(4)}','${id(1)}','A City','New York','US-NY',40.3,-73.4,null,'{}');
      insert into public.events(id,city_id,country_id,city,latitude,longitude,data_source,is_public,safety_gated,gated_location_private)
       select ('ff000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'${id(2)}','${id(1)}','Long Island',40.1,-73.2,'gaycities',true,false,false from generate_series(10,12) n;
      insert into public.events(id,city_id,country_id,state,city,latitude,longitude,data_source,is_public,safety_gated,gated_location_private)
       select ('ff000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'${id(4)}','${id(1)}','New Jersey','A City',40.3,-73.4,'gaycities',true,false,false from generate_series(13,14) n;
    `);
    await db.exec(migration);
    await db.exec(migration);
    const fingerprint = async (ids: string[], reason: string, expected: string | null) =>
      (
        await db.query<{ fingerprint: string }>(
          `select md5('gaycities'||string_agg(e.id::text||md5(concat_ws('|',e.city_id,e.country_id,$2::text,e.state,e.city,c.region_code,$3::text,e.latitude::float8,e.longitude::float8,e.safety_gated)),',' order by e.id)) fingerprint from public.events e join public.cities c on c.id=e.city_id where e.id=any($1::uuid[])`,
          [ids, reason, expected],
        )
      ).rows[0].fingerprint;
    const originalIds = [id(10), id(11), id(12)];
    const original = {
      member_type: 'event',
      member_count: 3,
      member_ids: originalIds,
      city_id: id(2),
      reason: 'non settlement',
      restricted: false,
      linked_region: 'US-NY',
      mapping_source: 'gaycities',
      hard_blocker: true,
      evidence: await fingerprint(originalIds, 'non settlement', null),
    };
    const add = (n: number, d: object = original, city = id(2)) =>
      db.query(
        "insert into public.review_queue(id,entity_type,entity_id,review_type,details) values($1,'city',$2,'city_link_conflict',$3)",
        [id(n), city, d],
      );
    const scope = async (n: number, evidence = original.evidence) =>
      (
        await db.query<{ scope: object | null }>(
          'select public.get_public_event_mapping_group_scope($1,$2) scope',
          [id(n), evidence],
        )
      ).rows[0].scope;
    const decision = (n: number, status: string, extra = '') =>
      db.exec(`update public.review_queue set status='${status}'${extra} where id='${id(n)}'`);
    await db.exec(
      `select set_config('request.jwt.claim.sub','${id(99)}',false),set_config('request.test.role','admin',false)`,
    );
    await add(20);
    const current = {
      assessment: 'current',
      original_count: 3,
      still_linked_count: 3,
      changed_link_count: 0,
      unavailable_count: 0,
      current_mapping_count: 3,
      evidence_current: true,
    };
    expect(await scope(20)).toEqual(current);
    expect(await scope(20, 'wrong fingerprint')).toEqual({
      assessment: 'unavailable',
      evidence_current: false,
    });
    // A non-geography edit leaves the original fingerprint valid.
    await db.exec(`update public.events set title='New title' where id='${id(10)}'`);
    expect(await scope(20)).toEqual(current);
    await decision(20, 'rejected');
    expect(await scope(20)).toBeNull();

    await add(21);
    await db.exec(
      `update public.events set city_id='${id(3)}',city='Correct city' where id='${id(10)}'`,
    );
    const changed = {
      assessment: 'changed',
      original_count: 3,
      still_linked_count: 2,
      changed_link_count: 1,
      unavailable_count: 0,
      current_mapping_count: 2,
      evidence_current: false,
    };
    expect(await scope(21)).toEqual(changed);
    for (const status of ['resolved', 'rejected']) {
      await expect(decision(21, status)).rejects.toThrow(
        'Original mapping membership or evidence has changed',
      );
    }
    // A human cannot spoof the scheduled reconciliation marker.
    await expect(
      decision(21, 'resolved', ',details=details||\'{"auto_closed":"evidence_changed"}\'::jsonb'),
    ).rejects.toThrow('Original mapping membership or evidence has changed');
    expect(
      (await db.query('select status,details from public.review_queue where id=$1', [id(21)]))
        .rows[0],
    ).toEqual({ status: 'pending', details: original });
    // Privacy changed: only aggregate unavailable count, no member details.
    await db.exec(
      `update public.events set safety_gated=true,gated_location_private=true,address='not returned' where id='${id(11)}'`,
    );
    expect(await scope(21)).toEqual({
      ...changed,
      still_linked_count: 1,
      unavailable_count: 1,
      current_mapping_count: 1,
    });
    // Original full reconciliation can still retire stale evidence; helper
    // never creates a replacement, edits members or changes hard blockers.
    await db.exec("select set_config('request.jwt.claim.sub','',false)");
    await decision(
      21,
      'resolved',
      ',details=details||\'{"auto_closed":"evidence_changed"}\'::jsonb',
    );
    await db.exec(`select set_config('request.jwt.claim.sub','${id(99)}',false)`);
    expect(await scope(21)).toBeNull();
    expect(
      (await db.query('select city_id from public.events where id=$1', [id(10)])).rows[0],
    ).toEqual({ city_id: id(3) });

    await db.exec(`update public.events set city_id='${id(2)}',city='Long Island' where id='${id(10)}';
      update public.events set safety_gated=false,gated_location_private=false,address=null where id='${id(11)}'`);
    await add(22);
    await db.exec(`update public.events set latitude=40.10001 where id='${id(11)}'`);
    expect(await scope(22)).toEqual({
      ...current,
      assessment: 'changed',
      current_mapping_count: 2,
      evidence_current: false,
    });
    await expect(decision(22, 'resolved')).rejects.toThrow(
      'Original mapping membership or evidence has changed',
    );
    await db.exec(`update public.events set latitude=40.1 where id='${id(11)}'`);
    await add(23, { ...original, evidence: '0'.repeat(32) });
    expect(await scope(23, '0'.repeat(32))).toEqual({
      ...current,
      assessment: 'changed',
      evidence_current: false,
    });
    // Malformed metadata cannot cause a cast error or silently allow a decision.
    await add(24, { ...original, member_ids: [id(10), id(10), id(12)] });
    expect(await scope(24)).toEqual({ assessment: 'unavailable', evidence_current: false });
    await expect(decision(24, 'rejected')).rejects.toThrow(
      'Original mapping membership or evidence has changed',
    );
    // Separate protected group types retain their existing decision path;
    // this endpoint does not read their members.
    await add(25, {
      ...original,
      restricted: true,
      member_type: 'venue',
      reason: 'region conflict',
    });
    expect(await scope(25)).toBeNull();
    await decision(25, 'rejected');
    await add(26, { ...original, member_type: 'venue', reason: 'source region conflict' });
    expect(await scope(26)).toBeNull();
    await decision(26, 'rejected');
    const regionIds = [id(13), id(14)];
    const region = {
      ...original,
      member_count: 2,
      member_ids: regionIds,
      city_id: id(4),
      reason: 'region conflict',
      expected_region: 'US-NJ',
      evidence: await fingerprint(regionIds, 'region conflict', 'US-NJ'),
    };
    await add(27, region, id(4));
    expect(await scope(27, region.evidence)).toEqual({
      ...current,
      original_count: 2,
      still_linked_count: 2,
      current_mapping_count: 2,
    });
    await db.exec(`update public.events set state='New York' where id='${id(14)}'`);
    expect(await scope(27, region.evidence)).toEqual({
      ...current,
      assessment: 'changed',
      original_count: 2,
      still_linked_count: 2,
      current_mapping_count: 1,
      evidence_current: false,
    });
    await db.exec("select set_config('request.test.role','editor',false)");
    await expect(scope(27, region.evidence)).rejects.toThrow('Admin account required');
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','api_private.public_event_mapping_scope(uuid,jsonb,boolean)','execute') direct",
        )
      ).rows[0],
    ).toEqual({ direct: false });
  } finally {
    await db.close();
  }
}, 30000);

it('blocks both actions until exact public event scope is available and current, without extending to protected groups', () => {
  const item = {
    queue_type: 'general-review',
    id: id(20),
    meta: {
      review_type: 'city_link_conflict',
      details: {
        member_type: 'event',
        member_count: 55,
        restricted: false,
        reason: 'non settlement',
        evidence: 'x',
      },
    },
  } as unknown as ReviewItem;
  expect(publicEventMappingDetails(item)).not.toBeNull();
  expect(cityMappingBlockReason(item, null, true)).toContain('Checking');
  expect(cityMappingBlockReason(item, null, false)).toContain('unavailable');
  expect(
    cityMappingBlockReason(
      item,
      {
        assessment: 'changed',
        evidence_current: false,
        original_count: 55,
        still_linked_count: 34,
      },
      false,
    ),
  ).toContain('changed');
  expect(
    cityMappingBlockReason(
      item,
      { assessment: 'current', evidence_current: true, original_count: 55, still_linked_count: 55 },
      false,
    ),
  ).toBeNull();
  expect(
    publicEventMappingDetails({
      ...item,
      meta: { ...item.meta, details: { ...publicEventMappingDetails(item), restricted: true } },
    }),
  ).toBeNull();
  expect(
    cityMappingBlockReason(
      {
        ...item,
        meta: {
          ...item.meta,
          details: { ...publicEventMappingDetails(item), member_type: 'venue' },
        },
      },
      null,
      false,
    ),
  ).toBeNull();
});
