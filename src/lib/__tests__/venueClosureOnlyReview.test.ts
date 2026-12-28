import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798492500_review_venue_closure_only.sql',
  'utf8',
);
const native = readFileSync(
  'supabase/migrations/20260914130200_location_closure_reference.sql',
  'utf8',
);
const closure = native.slice(
  native.indexOf('CREATE OR REPLACE FUNCTION public.venues_closure_sync()'),
  native.indexOf('FOR EACH ROW EXECUTE FUNCTION public.venues_closure_sync();') +
    'FOR EACH ROW EXECUTE FUNCTION public.venues_closure_sync();'.length,
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
it('requires current explicit public venue evidence and closes only its native lifecycle, preserving history and geography', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
 create type public.app_role as enum('admin','user');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
 create table location_closure_statuses(slug text primary key,counts_as_closed boolean);
 insert into location_closure_statuses values('open',false),('unknown',false),('permanently_closed',true);
 create table venues(id uuid primary key,name text,slug text,address text,city text,postal_code text,country text,organization_id uuid,duplicate_of_id uuid,review_status text default 'approved',seo_indexable boolean default true,safety_gated boolean default false,gated_location_private boolean default false,category text default 'bar',closure_status text default 'open',closed_at timestamptz,closed_on date,closed_on_precision text,closure_source text,updated_at timestamptz default now(),description text default 'original');
 create table organizations(id uuid primary key,primary_venue_id uuid references venues(id));
 create table events(id uuid primary key,venue_id uuid references venues(id),organizer_id uuid references venues(id),duplicate_of_id uuid,status text,start_date timestamptz,end_date timestamptz);
 create table venue_sources(id uuid,venue_id uuid references venues(id),payload jsonb);
 create table trips(id uuid,venue_id uuid references venues(id));
 create table redirects(slug text,venue_id uuid references venues(id));
 create table review_queue(id uuid primary key,entity_id uuid,entity_type text,review_type text,status text,details jsonb);
 create table entity_review_queue(entity_type text,entity_id uuid,field text,proposed_value jsonb,citations jsonb,model text,status text,reviewer_id uuid,reviewed_at timestamptz,reviewer_note text);
 create table venue_closed_audit(venue_id uuid,closed_at timestamptz,reason text,detail jsonb);
 create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
 create function public.fixture_bad_trigger() returns trigger language plpgsql as $$begin if new.name='bad' and new.closure_status='permanently_closed' then new.description='oops';end if;return new;end$$;
 create trigger fixture_bad before update on venues for each row execute function public.fixture_bad_trigger();`);
    await db.exec(closure);
    await db.exec(migration);
    for (let n = 1; n <= 13; n++)
      await db.exec(
        `insert into venues(id,name,slug,address,city,postal_code,country) values('${id(n)}','${n === 12 ? 'bad' : 'venue'}','old-venue-${n}','Example Street 18','Oxford','X1','UK');insert into review_queue values('${id(n + 100)}','${id(n)}','venue','city_link_conflict','pending','{"restricted":false,"hard_blocker":true,"evidence":"current"}');`,
      );
    await db.exec(`insert into venue_sources values('${id(201)}','${id(1)}','{"original":"publisher receipt"}');insert into trips values('${id(202)}','${id(1)}');insert into redirects values('former-slug','${id(1)}');
 insert into events values('${id(301)}','${id(1)}',null,null,'active','2010-04-04','2010-04-05'),('${id(302)}','${id(2)}',null,null,'active',now()+interval '1 day',null),('${id(303)}',null,'${id(3)}',null,'active',now()-interval '1 hour',now()+interval '1 hour'),('${id(304)}','${id(4)}',null,null,'active',null,null),('${id(305)}','${id(13)}',null,null,'active','2018-01-01',null);
 update venues set organization_id='${id(401)}' where id='${id(5)}';insert into organizations values('${id(402)}','${id(6)}');
 update venues set safety_gated=true,gated_location_private=true where id='${id(7)}';update venues set seo_indexable=false where id='${id(8)}';
 update review_queue set details=details||'{"member_ids":[]}' where id='${id(109)}';update review_queue set status='resolved' where id='${id(110)}';
 insert into entity_review_queue(entity_type,entity_id,field,status) values('venue','${id(11)}','closure_status','open');
 select set_config('test.uid','${id(900)}',false);select set_config('test.role','admin',false);`);
    type Context = { venue_id: string; evidence: string; updated_at: string; snapshot: string };
    const context = async (n: number) =>
      (
        await db.query<{ value: Context | null }>(
          'select public.get_review_venue_closure_only_context($1) value',
          [id(n + 100)],
        )
      ).rows[0].value;
    const c = await context(1);
    expect(c?.venue_id).toBe(id(1));
    for (let n = 2; n <= 11; n++) expect(await context(n)).toBeNull();
    const save = (n: number, c: Context, over: unknown[] = []) =>
      db.query(
        'select public.save_review_venue_closure_only($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          id(n + 100),
          c.venue_id,
          c.evidence,
          c.updated_at,
          c.snapshot,
          'https://example.gov/heritage/venue',
          'Authority confirms permanent closure at exact premises.',
          '2015-01-01',
          'year',
          true,
        ].map((v, i) => (over[i] === undefined ? v : over[i])),
      );
    const denied = await db.query<{ a: boolean; b: boolean; c: boolean }>(
      `select has_function_privilege('anon','public.get_review_venue_closure_only_context(uuid)','execute') a,has_function_privilege('anon','public.save_review_venue_closure_only(uuid,uuid,text,timestamptz,text,text,text,date,text,boolean)','execute') b,has_function_privilege('authenticated','api_private.review_venue_closure_eligible(uuid,uuid)','execute') c`,
    );
    expect(denied.rows[0]).toEqual({ a: false, b: false, c: false });
    await db.exec(`set role authenticated;select set_config('test.role','user',false)`);
    await expect(context(1)).rejects.toThrow(/Admin account/);
    await expect(save(1, c!)).rejects.toThrow(/Admin account/);
    await db.exec(`select set_config('test.role','admin',false)`);
    await expect(save(1, c!, [undefined, id(5)])).rejects.toThrow(/Review changed/);
    await expect(save(1, c!, [undefined, undefined, 'stale'])).rejects.toThrow(/Review changed/);
    await expect(
      save(1, c!, [undefined, undefined, undefined, undefined, 'stale']),
    ).rejects.toThrow(/Venue changed/);
    await expect(
      save(1, c!, [
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'https://example.gov',
        undefined,
        undefined,
        undefined,
        false,
      ]),
    ).rejects.toThrow(/Confirm permanent closure/);
    await expect(
      save(1, c!, [
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        '2015-02-01',
        'year',
      ]),
    ).rejects.toThrow(/past date/);
    await expect(save(13, (await context(13))!)).rejects.toThrow(/contradicts/);
    await expect(save(12, (await context(12))!)).rejects.toThrow(/Unexpected venue change/);
    await save(1, c!);
    await expect(save(1, c!)).rejects.toThrow(/Venue changed/);
    await db.exec('reset role');
    const result = await db.query(
      `select closure_status,closed_on::text,closed_on_precision,seo_indexable,closed_at is not null closed,organization_id,name,slug,address,city,description,review_status from venues where id='${id(1)}'`,
    );
    expect(result.rows[0]).toMatchObject({
      closure_status: 'permanently_closed',
      closed_on: '2015-01-01',
      closed_on_precision: 'year',
      seo_indexable: false,
      closed: true,
      organization_id: null,
      name: 'venue',
      slug: 'old-venue-1',
      address: 'Example Street 18',
      city: 'Oxford',
      description: 'original',
      review_status: 'approved',
    });
    expect(
      (await db.query(`select status,details from review_queue where id='${id(101)}'`)).rows[0],
    ).toEqual({
      status: 'pending',
      details: { restricted: false, hard_blocker: true, evidence: 'current' },
    });
    expect((await db.query('select payload from venue_sources')).rows[0]).toEqual({
      payload: { original: 'publisher receipt' },
    });
    expect(
      (await db.query(`select count(*)::int n from events where venue_id='${id(1)}'`)).rows[0],
    ).toEqual({ n: 1 });
    expect((await db.query('select count(*)::int n from trips')).rows[0]).toEqual({ n: 1 });
    expect((await db.query('select count(*)::int n from redirects')).rows[0]).toEqual({ n: 1 });
    expect((await db.query('select count(*)::int n from venue_closed_audit')).rows[0]).toEqual({
      n: 1,
    });
    expect((await db.query('select count(*)::int n from admin_review_repairs')).rows[0]).toEqual({
      n: 1,
    });
    expect(
      (await db.query("select count(*)::int n from entity_review_queue where status='approved'"))
        .rows[0],
    ).toEqual({ n: 1 });
    expect(
      (await db.query(`select description,closure_status from venues where id='${id(12)}'`))
        .rows[0],
    ).toEqual({ description: 'original', closure_status: 'open' });
  } finally {
    await db.close();
  }
}, 30000);
