import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798489000_jev_public_city_link_receipts.sql',
  'utf8',
);
const retryMigration = readFileSync(
  'supabase/migrations/99991798490100_jev_public_city_link_retry.sql',
  'utf8',
);
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
it('queues exactly one current public receipt research job, preserving outcome, attempts and case and native record decisions', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private; create role anon; create role authenticated; create role service_role;
 create table admin_review_cases(id uuid primary key,item jsonb,review_member_count int,fingerprint text,active bool default true,review_queue_type text default 'general-review',required_role text default 'admin');
 create schema auth;create type public.app_role as enum('admin','user');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
 create function public.review_case_can_read(text) returns boolean language sql stable as $$select current_setting('test.role',true)=$1$$;
 create table admin_automations(slug text,enabled bool);
 create table admin_review_automation_jobs(case_id uuid primary key,fingerprint text,policy_version text,status text,attempts int,next_attempt_at timestamptz,lease_token uuid,lease_expires_at timestamptz,outcome jsonb,updated_at timestamptz,review_block_reason text generated always as (outcome->>'reason') stored);
 create table admin_review_repairs(id bigint generated always as identity,entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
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
 insert into admin_review_cases(id,item,review_member_count,fingerprint) select '${id(5)}',jsonb_build_object('id',q.id,'entity_id',q.entity_id,'queue_type','general-review','meta',jsonb_build_object('review_type','city_link_conflict','details',q.details)),1,'case-version' from review_queue q;
 insert into venue_sources values('${id(6)}','${id(3)}','spartacus','123','https://spartacus.gayguide.travel/goingout/de/city/123_PublicCinema',repeat('a',64),'{"normalized":{"name":"Public Cinema","location":{"city":"Verified city","address":"Public street 5"}}}',now(),true);`);
    await db.exec(migration);
    await db.exec(retryMigration);
    await db.exec(retryMigration);
    await db.exec(`insert into admin_automations values('review_jev',true);
      insert into admin_review_automation_jobs(case_id,fingerprint,policy_version,status,attempts,next_attempt_at,outcome,updated_at)
      values('${id(5)}','case-version','jev-review-v1','blocked',3,now()+interval '3 hours','{"reason":"missing_source_url","blocker":"missing_source_url","evidence":[]}',now());
      select set_config('test.uid','${id(10)}',false);select set_config('test.role','admin',false);`);
    const evidence = (
      await db.query<{ evidence: string }>("select details->>'evidence' evidence from review_queue")
    ).rows[0].evidence;
    type Context = {
      review_id: string;
      native_evidence: string;
      case_id: string;
      case_fingerprint: string;
      proof: string;
      receipt_hash: string;
    };
    const context = async (review = id(4), ev = evidence) =>
      (
        await db.query<{ value: Context | null }>(
          'select public.get_jev_public_city_link_retry_context($1,$2) value',
          [review, ev],
        )
      ).rows[0].value;
    const queue = (
      ctx: Context,
      review = id(4),
      ev = evidence,
      caseId = id(5),
      fingerprint = ctx.case_fingerprint,
      proof = ctx.proof,
    ) =>
      db.query('select public.queue_jev_public_city_link_retry($1,$2,$3,$4,$5) value', [
        review,
        ev,
        caseId,
        fingerprint,
        proof,
      ]);
    const first = await context();
    expect(first).toMatchObject({
      review_id: id(4),
      native_evidence: evidence,
      case_id: id(5),
      case_fingerprint: 'case-version',
      receipt_hash: 'a'.repeat(64),
    });
    expect(await context(id(5))).toBeNull(); // automation case is not native queue id
    expect(await context(id(4), 'b'.repeat(32))).toBeNull();
    await expect(queue(first!, id(4), evidence, id(7))).rejects.toThrow(/changed/);
    await expect(queue(first!, id(4), evidence, id(5), 'wrong')).rejects.toThrow(/changed/);
    await expect(queue(first!, id(4), evidence, id(5), 'case-version', 'wrong')).rejects.toThrow(
      /changed/,
    );
    for (const [change, undo] of [
      ['update admin_review_cases set active=false', 'update admin_review_cases set active=true'],
      [
        'update admin_review_cases set review_member_count=2',
        'update admin_review_cases set review_member_count=1',
      ],
      [
        "update admin_review_cases set fingerprint='new'",
        "update admin_review_cases set fingerprint='case-version'",
      ],
      [
        "update admin_review_cases set required_role='other'",
        "update admin_review_cases set required_role='admin'",
      ],
      ["update review_queue set status='resolved'", "update review_queue set status='pending'"],
      [
        'update review_queue set details=details||\'{"restricted":true}\'',
        'update review_queue set details=details||\'{"restricted":false}\'',
      ],
      ['update venues set safety_gated=true', 'update venues set safety_gated=false'],
      [
        'update venues set gated_location_private=true',
        'update venues set gated_location_private=false',
      ],
      ["update venues set category='cruising'", "update venues set category='bar'"],
      [
        "update venue_sources set source_entity_id='456'",
        "update venue_sources set source_entity_id='123'",
      ],
      [
        'update admin_review_automation_jobs set outcome=\'{"reason":"protected_review"}\'',
        'update admin_review_automation_jobs set outcome=\'{"reason":"missing_source_url","blocker":"missing_source_url","evidence":[]}\'',
      ],
      [
        "update admin_review_automation_jobs set status='running'",
        "update admin_review_automation_jobs set status='blocked'",
      ],
      ['update admin_automations set enabled=false', 'update admin_automations set enabled=true'],
    ]) {
      await db.exec(change);
      expect(await context()).toBeNull();
      await expect(queue(first!)).rejects.toThrow(/changed/);
      await db.exec(undo);
    }
    await db.query(
      'insert into admin_review_cases select $1,item,review_member_count,fingerprint,active,review_queue_type,required_role from admin_review_cases',
      [id(8)],
    );
    expect(await context()).toBeNull();
    await db.query('delete from admin_review_cases where id=$1', [id(8)]);
    await db.exec("update venue_sources set payload_hash=repeat('b',64)");
    await expect(queue(first!)).rejects.toThrow(/changed/);
    const second = await context();
    expect(second?.receipt_hash).toBe('b'.repeat(64));
    const before = (
      await db.query(
        "select to_jsonb(j)-array['status','next_attempt_at','updated_at'] job from admin_review_automation_jobs j",
      )
    ).rows[0];
    const native = (await db.query('select to_jsonb(q) q from review_queue q')).rows[0];
    const venue = (await db.query('select to_jsonb(v) v from venues v')).rows[0];
    const source = (await db.query('select to_jsonb(s) s from venue_sources s')).rows[0];
    await db.exec('set role authenticated');
    await queue(second!);
    await db.exec('reset role');
    expect(
      (await db.query('select status,attempts from admin_review_automation_jobs')).rows[0],
    ).toEqual({ status: 'queued', attempts: 3 });
    expect(
      (
        await db.query(
          "select to_jsonb(j)-array['status','next_attempt_at','updated_at'] job from admin_review_automation_jobs j",
        )
      ).rows[0],
    ).toEqual(before);
    expect((await db.query('select to_jsonb(q) q from review_queue q')).rows[0]).toEqual(native);
    expect((await db.query('select to_jsonb(v) v from venues v')).rows[0]).toEqual(venue);
    expect((await db.query('select to_jsonb(s) s from venue_sources s')).rows[0]).toEqual(source);
    expect((await db.query('select next_value from admin_review_repairs')).rows[0]).toMatchObject({
      next_value: {
        status: 'queued',
        actor: id(10),
        attempts: 3,
        review_id: id(4),
        receipt_hash: 'b'.repeat(64),
      },
    });
    // Simulate a later normal worker block, same receipt; cannot retry again.
    await db.exec(
      "update admin_review_automation_jobs set status='blocked',attempts=4,updated_at=now()+interval '1 minute'",
    );
    expect(await context()).toBeNull();
    await expect(queue(second!)).rejects.toThrow(/changed/);
    await db.exec("update venue_sources set payload_hash=repeat('c',64)");
    expect(await context()).not.toBeNull();
    await db.exec("select set_config('test.role','user',false)");
    await expect(context()).rejects.toThrow(/Admin account required/);
    await expect(queue(second!)).rejects.toThrow(/Admin account required/);
    expect(
      (
        await db.query(
          "select has_function_privilege('anon','public.queue_jev_public_city_link_retry(uuid,text,uuid,text,text)','execute') allowed",
        )
      ).rows[0],
    ).toEqual({ allowed: false });
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','api_private.queue_jev_public_city_link_retry(uuid,text,uuid,text,text)','execute') allowed",
        )
      ).rows[0],
    ).toEqual({ allowed: false });
  } finally {
    await db.close();
  }
}, 30000);
