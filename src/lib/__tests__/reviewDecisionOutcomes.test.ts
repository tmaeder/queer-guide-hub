import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798306836_review_decision_outcomes.sql',
  'utf8',
);
const EVENT = '00000000-0000-0000-0000-0000000000e1';
const CITY = '00000000-0000-0000-0000-0000000000c1';
const ORG = '00000000-0000-0000-0000-0000000000a1';
const REVIEW = '00000000-0000-0000-0000-0000000000b1';
const ACTOR = '00000000-0000-0000-0000-0000000000f1';
const batch = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;

/** The tables and helpers the migration relies on, reduced to the columns it touches. */
const schema = `
create role anon; create role authenticated; create role service_role;
create schema api_private; create schema auth;
create type public.app_role as enum('admin');
create function auth.uid() returns uuid language sql as $$ select '${ACTOR}'::uuid $$;
create function api_private.assert_venue_bundle_admin() returns void language plpgsql as $$
 begin if current_setting('app.admin',true)='no' then raise exception 'Admin account required' using errcode='42501';end if;end $$;
create table public.events(id uuid primary key,title text,venue_name text,venue_id uuid,landmark_id uuid,city_id uuid,
 start_date timestamptz,status text default 'active',duplicate_of_id uuid,date_status text default 'confirmed',
 last_verified_at timestamptz,liveness_status text,field_provenance jsonb,updated_at timestamptz default now());
create table public.event_quality_issues(id uuid primary key default gen_random_uuid(),event_id uuid,dimension text,issue_code text,
 severity text,status text default 'open',evidence jsonb default '{}',evidence_hash text,resolved_at timestamptz,resolution text,
 reviewed_by uuid,reviewed_at timestamptz);
create unique index on public.event_quality_issues(event_id,issue_code) where status='open';
create table public.event_quality_current(event_id uuid primary key,open_issue_codes text[]);
create table public.review_queue(id uuid primary key default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,
 details jsonb,status text,resolved_by uuid,resolved_at timestamptz);
create table public.profiles(id uuid,user_id uuid);
create table public.admin_review_cases(id uuid primary key default gen_random_uuid(),active boolean,item jsonb,members jsonb,updated_at timestamptz);
create table public.admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text);
create table public.cities(id uuid primary key,name text,duplicate_of_id uuid,shell_status text,is_capital boolean,is_regional_capital boolean,
 seo_indexable boolean,field_provenance jsonb,updated_at timestamptz default now());
create table public.geo_cms_verifications(place_id uuid primary key,status text,checks jsonb);
create table public.organizations(id uuid primary key,website text,images text[]);
create table public.venues(id uuid primary key,website text,images text[]);
create table public.entity_review_queue(id uuid primary key,entity_type text,entity_id uuid,field text,proposed_value jsonb,status text,
 reviewer_id uuid,reviewed_at timestamptz,reviewer_note text);
create table public.image_assets(id uuid primary key,is_flagged boolean,flagged_reason text);
create table public.image_asset_links(asset_id uuid);
create function public.geo_cms_fingerprint(p uuid) returns text language sql as $$ select 'fp' $$;
create function public.geo_cms_verify(p uuid) returns jsonb language plpgsql as $$ begin
 insert into public.geo_cms_verifications select c.id,
  case when c.field_provenance#>>'{city_place_audit,status}'='non_city' then 'review' else 'country_checked' end,
  jsonb_build_object('country_match',c.name<>'Wrong country','reason','x') from public.cities c where c.id=p
 on conflict(place_id) do update set status=excluded.status,checks=excluded.checks;return '{}';end $$;
create function public.admin_review_item(q text,p uuid) returns jsonb language sql as $$
 select case q when 'event-quality' then (select to_jsonb(i) from public.event_quality_issues i where i.id=p and i.status='open')
  when 'geography' then (select to_jsonb(v) from public.geo_cms_verifications v where v.place_id=p and v.status='review')
  when 'quality-other' then (select to_jsonb(r) from public.entity_review_queue r where r.id=p and r.status='open') end $$;
create function api_private.reject_entity_review(p uuid,n text) returns jsonb language sql as $$
 update public.entity_review_queue set status='rejected',reviewer_id=auth.uid(),reviewed_at=now(),reviewer_note=n where id=p;select '{}'::jsonb $$;
create function api_private.event_has_accepted_location_review(p uuid) returns boolean language sql as $$
 select exists(select 1 from public.events e join public.event_quality_issues i on i.event_id=e.id where e.id=p and i.status='accepted'
  and i.issue_code='NAMED_VENUE_UNLINKED' and i.evidence_hash=md5(jsonb_build_object('venue_name',e.venue_name,'city_id',e.city_id)::text)) $$;
create function api_private.event_has_verified_nonfixed_location(p uuid,j jsonb) returns boolean language sql as $$ select false $$;
create function public.find_event_venue_candidates(p integer,b boolean) returns table(event_id uuid) language sql as $$
 select e.id from public.events e where e.venue_id is null
  and not api_private.event_has_verified_nonfixed_location(e.id,e.field_provenance) $$;
create function public.event_quality_findings(p uuid) returns table(issue_code text) language sql as $$
 select 'LIVENESS_STALE' from public.events where id=p
        and (last_verified_at is null or last_verified_at<now()-interval '7 days') $$;
create function public.org_imagery_candidates(p integer) returns setof uuid language sql as $$
 select o.id from public.organizations o where true
    and (o.images is null or cardinality(o.images) = 0) $$;
create function public.venue_imagery_candidates(p_tier text,p integer) returns setof uuid language sql as $$
 select v.id from public.venues v where true
    and (v.images is null or cardinality(v.images) = 0) $$;`;

let db: PGlite;
const one = async <T = Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows[0];
const count = async (sql: string) =>
  Number((await one<{ n: number }>(`select count(*) n ${sql}`)).n);
interface Result {
  saved: string[];
  failed: { error: string }[];
  undone: number;
  skipped: { error: string }[];
}
const target = async (table: string, id: string) =>
  (
    await one<{ t: string }>(
      `select jsonb_build_array(jsonb_build_object('id',id,'updated_at',updated_at))::text t from ${table} where id='${id}'`,
    )
  ).t;
const decide = async (n: number, outcome: string, targets: string, kind = 'null') =>
  (
    await one<{ r: Result }>(
      `select public.decide_admin_review_outcome('${batch(n)}','${outcome}','${targets}'::jsonb,${kind},'note') r`,
    )
  ).r;
const undo = async (n: number) =>
  (await one<{ r: Result }>(`select public.undo_admin_review_outcome('${batch(n)}') r`)).r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(migration);
}, 60_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`truncate public.events,public.event_quality_issues,public.event_quality_current,public.review_queue,
    public.admin_review_cases,public.admin_review_decisions,public.cities,public.geo_cms_verifications,public.organizations,
    public.entity_review_queue,public.image_assets,public.image_asset_links,api_private.review_outcome_actions;
   select set_config('app.admin','yes',false);
   insert into public.events(id,title,venue_name,city_id,start_date,field_provenance)
    values('${EVENT}','Pride','Different locations','${CITY}',now()+interval '200 days','{"title":{"source":"x"}}');
   insert into public.event_quality_issues(event_id,dimension,issue_code,severity,evidence,evidence_hash) values
    ('${EVENT}','linkage','NAMED_VENUE_UNLINKED','medium','{"old":1}','h'),('${EVENT}','freshness','LIVENESS_STALE','high','{}','l');
   insert into public.event_quality_current values('${EVENT}','{LIVENESS_STALE,NAMED_VENUE_UNLINKED}');
   insert into public.review_queue(entity_type,entity_id,review_type,details,status) values('event','${EVENT}','venue_link_candidate','{"source":"s"}','pending');
   insert into public.admin_review_cases(active,item,members) select true,jsonb_build_object('entity_id',event_id),
    jsonb_build_array(jsonb_build_object('queue_type','event-quality','id',id)) from public.event_quality_issues;`);
});

describe('no fixed venue', () => {
  it('closes only the venue question and keeps the linker away', async () => {
    const targets = await target('public.events', EVENT);
    expect(await count('from public.find_event_venue_candidates(1,true)')).toBe(1);
    expect(await decide(1, 'no_fixed_venue', targets, "'changes'")).toMatchObject({
      saved: [EVENT],
      failed: [],
    });
    expect(
      await one(
        `select status,resolution from public.event_quality_issues where issue_code='NAMED_VENUE_UNLINKED'`,
      ),
    ).toEqual({
      status: 'accepted',
      resolution: 'No fixed venue: the location changes. note',
    });
    expect(await count(`from public.review_queue where status='pending'`)).toBe(0);
    expect(await count('from public.find_event_venue_candidates(1,true)')).toBe(0);
    expect(await count('from public.admin_review_cases where active')).toBe(1);
    expect(await one('select open_issue_codes c from public.event_quality_current')).toEqual({
      c: ['LIVENESS_STALE'],
    });
    // The place changed in the source: the question is open again.
    await db.exec(`update public.events set venue_name='SchwuZ'`);
    expect(await count('from public.find_event_venue_candidates(1,true)')).toBe(1);
  });

  it('is undone completely', async () => {
    const before = await db.query('select * from public.event_quality_issues order by issue_code');
    await decide(1, 'no_fixed_venue', await target('public.events', EVENT), "'not_announced'");
    expect(await undo(1)).toMatchObject({ undone: 1, skipped: [] });
    expect(
      (await db.query('select * from public.event_quality_issues order by issue_code')).rows,
    ).toEqual(before.rows);
    expect(await one('select status,details,resolved_at from public.review_queue')).toEqual({
      status: 'pending',
      details: { source: 's' },
      resolved_at: null,
    });
    expect(await count('from public.admin_review_cases where active')).toBe(2);
  });

  it('needs a reason and refuses an event that changed or already has a venue', async () => {
    const targets = await target('public.events', EVENT);
    expect((await decide(1, 'no_fixed_venue', targets)).failed[0].error).toMatch(/why/);
    await db.exec(`update public.events set updated_at=updated_at+interval '1 minute'`);
    expect((await decide(2, 'no_fixed_venue', targets, "'changes'")).failed[0].error).toMatch(
      /changed/,
    );
    await db.exec(`update public.events set venue_id='${ORG}'`);
    expect(
      (await decide(3, 'no_fixed_venue', await target('public.events', EVENT), "'changes'"))
        .failed[0].error,
    ).toMatch(/already has/);
    expect(await count(`from public.event_quality_issues where status='open'`)).toBe(2);
  });
});

describe('date not confirmed', () => {
  const findings = () => count(`from public.event_quality_findings('${EVENT}')`);

  it('marks the date as expected without recording a check', async () => {
    await decide(1, 'date_unconfirmed', await target('public.events', EVENT));
    expect(
      await one(
        `select date_status,last_verified_at,liveness_status,field_provenance->'title' t from public.events`,
      ),
    ).toEqual({
      date_status: 'projected',
      last_verified_at: null,
      liveness_status: null,
      t: { source: 'x' },
    });
    expect(await findings()).toBe(0);
  });

  it.each(['30 days', '201 days'])('asks again when the start moves to %s', async (start) => {
    await decide(1, 'date_unconfirmed', await target('public.events', EVENT));
    await db.exec(`update public.events set start_date=now()+interval '${start}'`);
    expect(await findings()).toBe(1);
  });

  it('refuses an event that starts soon', async () => {
    await db.exec(`update public.events set start_date=now()+interval '20 days'`);
    const result = await decide(1, 'date_unconfirmed', await target('public.events', EVENT));
    expect(result.failed[0].error).toMatch(/within 30 days/);
  });

  it('is undone, unless a source confirmed the date since', async () => {
    await decide(1, 'date_unconfirmed', await target('public.events', EVENT));
    expect(await undo(1)).toMatchObject({ undone: 1 });
    expect(await one('select date_status,field_provenance p from public.events')).toEqual({
      date_status: 'confirmed',
      p: { title: { source: 'x' } },
    });
    expect(await findings()).toBe(1);
    await decide(2, 'date_unconfirmed', await target('public.events', EVENT));
    await db.exec(`update public.events set date_status='confirmed'`);
    expect(await undo(2)).toMatchObject({
      undone: 0,
      skipped: [{ error: expect.stringMatching(/confirmed/) }],
    });
  });
});

describe('not a city', () => {
  const add = (name = 'Perlacher Forst', extra = 'false') =>
    db.exec(`insert into public.cities values('${CITY}','${name}',null,'real',${extra},false,true,
     '{"city_place_audit":{"status":"non_city","sources":["s"]}}');select public.geo_cms_verify('${CITY}')`);

  it('hides the record, keeps the evidence and can be undone', async () => {
    await add();
    const before = await one('select seo_indexable,field_provenance from public.cities');
    expect(await decide(1, 'not_a_city', await target('public.cities', CITY))).toMatchObject({
      saved: [CITY],
    });
    expect(
      await one(
        `select seo_indexable s,shell_status t,field_provenance->'city_place_audit' a from public.cities`,
      ),
    ).toMatchObject({
      s: false,
      t: 'real',
      a: { status: 'reference_only', sources: ['s'] },
    });
    expect(await count(`from public.geo_cms_verifications where status='review'`)).toBe(0);
    await undo(1);
    expect(await one('select seo_indexable,field_provenance from public.cities')).toEqual(before);
    expect(await count(`from public.geo_cms_verifications where status='review'`)).toBe(1);
  });

  it.each([
    ['Wrong country', 'false', /country/],
    ['Berlin', 'true', /capital/],
  ])('refuses %s', async (name, capital, error) => {
    await add(name, capital);
    expect(
      (await decide(1, 'not_a_city', await target('public.cities', CITY))).failed[0].error,
    ).toMatch(error);
    expect(await count('from public.cities where seo_indexable')).toBe(1);
  });
});

describe('image rights missing', () => {
  const targets = `[{"id":"${REVIEW}"}]`;
  const add = (source = 'venue_website') =>
    db.exec(`insert into public.organizations values('${ORG}','https://a.example',null);
     insert into public.image_assets values('${CITY}',false,null);
     insert into public.entity_review_queue values('${REVIEW}','organization','${ORG}','cover_photo',
      '{"source":"${source}","asset_id":"${CITY}"}','open')`);
  const candidates = () => count('from public.org_imagery_candidates(5)');

  it('stops proposals from that website until the website changes', async () => {
    await add();
    expect(await candidates()).toBe(1);
    expect(await decide(1, 'image_rights_missing', targets)).toMatchObject({ saved: [REVIEW] });
    expect(await candidates()).toBe(0);
    expect(await one('select flagged_reason r from public.image_assets')).toEqual({
      r: 'rights_missing',
    });
    await db.exec(`update public.organizations set website='https://b.example'`);
    expect(await candidates()).toBe(1);
  });

  it('is undone', async () => {
    await add();
    await decide(1, 'image_rights_missing', targets);
    expect(await undo(1)).toMatchObject({ undone: 1 });
    expect(await candidates()).toBe(1);
    expect(
      await count(`from public.entity_review_queue where status='open' and reviewer_note is null`),
    ).toBe(1);
    expect(await count('from public.image_assets where is_flagged')).toBe(0);
  });

  it('is not offered for a licensed Commons file', async () => {
    await add('wikimedia_commons');
    expect((await decide(1, 'image_rights_missing', targets)).failed[0].error).toMatch(/licence/);
    expect(await count(`from public.entity_review_queue where status='open'`)).toBe(1);
  });
});

it('repeats a batch without a second change and denies other accounts', async () => {
  const targets = await target('public.events', EVENT);
  await decide(1, 'no_fixed_venue', targets, "'several'");
  expect(await decide(1, 'no_fixed_venue', targets, "'several'")).toMatchObject({
    saved: [EVENT],
    failed: [],
  });
  expect(await count('from public.admin_review_decisions')).toBe(1);
  await db.exec(`select set_config('app.admin','no',false)`);
  await expect(decide(2, 'no_fixed_venue', targets, "'several'")).rejects.toThrow(/Admin account/);
  await expect(undo(1)).rejects.toThrow(/Admin account/);
});

it('counts only live content on the matching geographic key during place verification', async () => {
  await db.exec('begin');
  try {
    await db.exec(`
      create function public.geo_cms_assert_reader() returns void language sql as 'select api_private.assert_venue_bundle_admin()';
      create table geo_places(id uuid,place_type text,name text,slug text,parent_id uuid,country_id uuid,city_id uuid,
        latitude numeric,longitude numeric,updated_at timestamptz,safety_gated boolean,duplicate_of_id uuid,seo_indexable boolean);
      create table countries(id uuid,name text,code text);
      create table cms_content_metadata(source_id uuid,source_table text,workflow_state text);
      alter table cities add region_code text, add region_name text;
      alter table geo_cms_verifications add fingerprint text;
      alter table events add country_id uuid, add queer_village_id uuid;
      alter table venues alter id set default gen_random_uuid(), add country_id uuid, add city_id uuid, add queer_village_id uuid, add duplicate_of_id uuid, add review_status text;
      create table hotels(country_id uuid,city_id uuid,queer_village_id uuid,duplicate_of_id uuid,archived_at timestamptz);
      insert into geo_places(id,place_type) values ('${CITY}','city'),('${ORG}','country'),('${REVIEW}','village');
      update events set country_id='${ORG}',queer_village_id='${REVIEW}';
      insert into events(id,country_id,status) values(gen_random_uuid(),'${ORG}','cancelled');
      insert into hotels(city_id,archived_at) values ('${CITY}',now()),('${CITY}',null);
      insert into venues(country_id,review_status,duplicate_of_id) values
        ('${ORG}','archived',null),('${ORG}',null,gen_random_uuid()),('${ORG}',null,null);
      insert into venues(city_id) values ('${ORG}');
    `);
    await db.exec(
      readFileSync('supabase/migrations/99991798462075_review_outcome_geo_checks.sql', 'utf8'),
    );
    const record = (id: string) => one(`select api_private.geo_cms_record('${id}') as place`);
    expect(await record(CITY)).toMatchObject({
      place: { event_count: 1, hotel_count: 1, venue_count: 0 },
    });
    expect(await record(ORG)).toMatchObject({
      place: { event_count: 1, hotel_count: 0, venue_count: 1 },
    });
    expect(await record(REVIEW)).toMatchObject({
      place: { event_count: 1, hotel_count: 0, venue_count: 0 },
    });
    await db.exec("set local app.admin='no'");
    await expect(record(CITY)).rejects.toThrow('Admin account required');
  } finally {
    await db.exec('rollback');
  }
});
