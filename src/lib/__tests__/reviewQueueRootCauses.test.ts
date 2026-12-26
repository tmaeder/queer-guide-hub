/** Review-queue causes fixed on 2026-12-26, replayed on the shapes that produced them. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const sql = (slug: string) =>
  readFileSync(
    join(
      DIR,
      readdirSync(DIR).find((f) => f.endsWith(`_${slug}.sql`))!,
    ),
    'utf8',
  );
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const CITY = id(900);
const US = id(901);
let db: PGlite;
const rows = async <T>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema cron;
    create function cron.schedule(text,text,text) returns bigint language sql as 'select 1::bigint';
    create table admin_automations(slug text unique,name text,description text,enabled boolean,trigger jsonb,schedule text,action jsonb,conditions jsonb,managed_by text);
    create function assert_admin_or_internal() returns void language sql as '';
    create function normalize_name(text) returns text language sql immutable as $$select nullif(btrim(regexp_replace(lower($1),'[^a-z0-9]+',' ','g')),'')$$;
    create function dedup_despace(text) returns text language sql immutable as $$select regexp_replace(lower($1),'[^a-z0-9]+','','g')$$;
    create function dedup_house_number(text) returns text language sql immutable as $$select substring($1 from '^\\s*(\\d+)')$$;
    create function dedup_street_key(text) returns text language sql immutable as $$select regexp_replace(lower(regexp_replace($1,'^\\s*\\d+','')),'[^a-z0-9]+','','g')$$;
    create function api_private.event_has_accepted_location_review(uuid) returns boolean language sql as 'select false';
    create function api_private.event_has_verified_nonfixed_location(uuid,jsonb) returns boolean language sql as 'select false';
    create function api_private.event_source_lists_multiple_venues(uuid,text,text,text,text) returns boolean language sql as 'select false';
    create function api_private.event_location_label_kind(text,text,uuid,uuid) returns text language sql as 'select null::text';
    create function api_private.event_date_reviewed_unconfirmed(text,jsonb,timestamptz) returns boolean language sql as 'select false';
    create table events(id uuid primary key,title text,start_date timestamptz,city_id uuid default '${CITY}',country_id uuid default '${US}',venue_id uuid,
      venue_name text,address text,website text,ticket_url text,duplicate_of_id uuid,is_public boolean default true,location_kind text default 'venue',
      status text default 'active',date_status text,field_provenance jsonb,data_source text,external_id text,last_verified_at timestamptz,
      liveness_checked_at timestamptz,liveness_status text,updated_at timestamptz default now());
    create table venues(id uuid primary key,name text,name_normalized text,city_id uuid default '${CITY}',country_id uuid default '${US}',address text,
      website_domain text,duplicate_of_id uuid,closed_at timestamptz,closure_status text default 'open',review_status text default 'approved');
    create table review_queue(id uuid default gen_random_uuid(),entity_type text default 'event',entity_id uuid,review_type text default 'venue_link_candidate',
      status text default 'pending',details jsonb,resolved_by uuid,resolved_at timestamptz);
    create table event_quality_issues(id uuid default gen_random_uuid(),event_id uuid,issue_code text,status text default 'open',resolution text,resolved_at timestamptz,reviewed_at timestamptz);
    create table event_quality_current(event_id uuid,open_issue_codes text[],issue_codes text[]);
    create table event_sources(event_id uuid,last_seen_at timestamptz);
    create table dedup_review_queue(id uuid primary key default gen_random_uuid(),entity_type text default 'event',keep_id uuid,drop_id uuid,status text default 'open',reviewed_at timestamptz,reviewer_note text);
    create table admin_review_cases(id uuid default gen_random_uuid(),case_key text,active boolean default true,updated_at timestamptz,item jsonb);
    create function event_quality_findings(p uuid) returns table(code text) language sql as $f$
      with e as (select *,'current' event_scope from public.events where id=p)
      select 'LIVENESS_STALE' from e where event_scope='current' and coalesce(status,'active')='active'
        and (website is not null or ticket_url is not null)
        and (last_verified_at is null or last_verified_at<now()-interval '7 days') and not api_private.event_date_reviewed_unconfirmed(date_status,field_provenance,start_date) $f$;
    create function api_private.jev_record(p_table text,p_id uuid) returns jsonb language sql as $$select to_jsonb(e) from public.events e where p_table='events' and id=p_id$$;
    create function api_private.decide_admin_review_case(p_id uuid,p_action text,p_note text,p_fingerprint text,p_confirm boolean,p_payload jsonb) returns text language plpgsql as $f$
      declare c public.admin_review_cases; begin select * into c from public.admin_review_cases where id=p_id;
      if p_fingerprint<>'f' then raise exception 'Case evidence changed. Reload before deciding.' using errcode='40001'; end if;
      return p_action; end $f$;`);
  for (const slug of [
    'event_merge_closes_its_findings',
    'event_venue_link_by_address',
    'liveness_review_needs_a_near_event',
    'review_decision_names_record_version',
  ])
    await db.exec(sql(slug));
  await db.exec(`create trigger t after update of duplicate_of_id on events
    for each row execute function reconcile_duplicate_event_quality()`);
}, 60_000);
beforeEach(() =>
  db.exec(
    'truncate events,venues,review_queue,event_quality_issues,event_quality_current,event_sources,dedup_review_queue,admin_review_cases',
  ),
);
afterAll(() => db.close());

describe('venue link by address', () => {
  const event = async (n: number, name: string, address: string | null, website: string | null) => {
    await db.query(
      `insert into events(id,title,start_date,venue_name,address,website) values($1,$2,now()+interval '9 days',$3,$4,$5)`,
      [id(n), `Night ${n}`, name, address, website],
    );
    await db.query('insert into review_queue(entity_id) values($1)', [id(n)]);
    await db.query(
      `insert into event_quality_issues(event_id,issue_code) values($1,'NAMED_VENUE_UNLINKED')`,
      [id(n)],
    );
  };
  const venue = (n: number, name: string, address: string | null, domain: string | null = null) =>
    db.query('insert into venues(id,name,address,website_domain) values($1,$2,$3,$4)', [
      id(n),
      name,
      address,
      domain,
    ]);
  const run = async () => {
    await db.exec('select api_private.run_event_venue_address_link(200,false)');
    return Object.fromEntries(
      (
        await rows<{ id: string; v: string | null }>('select id,venue_id v from events order by id')
      ).map((r) => [Number(r.id.slice(-4)), r.v && Number(r.v.slice(-4))]),
    );
  };

  it('links the same name with the same address or website and closes both findings', async () => {
    await venue(101, 'Eagle NYC', '554 W 28th St');
    await venue(102, 'Green Lantern', null, 'greenlantern.example');
    await event(1, 'Eagle NYC', '554 W 28th St', null);
    await event(2, 'Green Lantern', null, 'https://www.greenlantern.example/events');
    expect(await run()).toEqual({ 1: 101, 2: 102 });
    expect(await rows(`select 1 from review_queue where status='pending'`)).toHaveLength(0);
    expect(await rows(`select 1 from event_quality_issues where status='open'`)).toHaveLength(0);
  });

  it('leaves the name alone, two candidates, another house number and a decided case', async () => {
    await venue(101, 'The Eagle', null);
    await venue(102, 'Twin', '1 Main St');
    await venue(103, 'Twin', '1 Main St');
    await venue(104, 'Moved', '5 Main St', 'moved.example');
    await venue(105, 'Decided', '9 Main St');
    await event(1, 'The Eagle', '7 High St', null);
    await event(2, 'Twin', '1 Main St', null);
    await event(3, 'Moved', '6 Main St', 'https://moved.example');
    await event(4, 'Decided', '9 Main St', null);
    await db.query(
      `insert into review_queue(entity_id,status,resolved_by) values($1,'rejected',$2)`,
      [id(4), id(999)],
    );
    expect(await run()).toEqual({ 1: null, 2: null, 3: null, 4: null });
    expect(await rows(`select 1 from review_queue where status='pending'`)).toHaveLength(4);
  });
});

it('a merge closes every finding that rested on the merged event, and no other', async () => {
  for (const n of [1, 2, 3, 4])
    await db.query('insert into events(id,title) values($1,$2)', [id(n), 'x']);
  await db.query(
    `insert into dedup_review_queue(id,keep_id,drop_id) values($1,$2,$3),($4,$5,$3),($6,$5,$7)`,
    [id(51), id(1), id(2), id(52), id(3), id(53), id(4)],
  );
  await db.query(
    `insert into event_quality_issues(event_id,issue_code) select x,'DEDUP_CANDIDATE' from unnest($1::uuid[]) x`,
    [[id(1), id(2), id(3), id(4)]],
  );
  await db.query(`insert into admin_review_cases(case_key) values($1),($2)`, [
    `dedup-review:${id(52)}`,
    `dedup-review:${id(53)}`,
  ]);
  await db.query('update events set duplicate_of_id=$1 where id=$2', [id(1), id(2)]);
  expect(await rows(`select id from dedup_review_queue where status='open'`)).toEqual([
    { id: id(53) },
  ]);
  // 3 and 4 still form an open pair of their own.
  expect(
    await rows(`select event_id from event_quality_issues where status='open' order by 1`),
  ).toEqual([{ event_id: id(3) }, { event_id: id(4) }]);
  expect(await rows('select case_key from admin_review_cases where active')).toEqual([
    { case_key: `dedup-review:${id(53)}` },
  ]);
  await db.query('insert into dedup_review_queue(keep_id,drop_id) values($1,$2)', [id(3), id(2)]);
  expect(await rows(`select 1 from dedup_review_queue where status='open'`)).toHaveLength(1);
});

it('asks about an unconfirmed event only when it is near, unlisted and overdue for the machine', async () => {
  const ask = async (start: string, checked: string | null, seen: string | null) => {
    await db.exec('truncate events,event_sources');
    await db.query(
      `insert into events(id,start_date,website,liveness_checked_at) values($1,now()+$2::interval,'https://x.example',now()-$3::interval)`,
      [id(1), start, checked],
    );
    if (seen)
      await db.query('insert into event_sources values($1,now()-$2::interval)', [id(1), seen]);
    return (await rows('select * from event_quality_findings($1)', [id(1)])).length;
  };
  expect(await ask('3 days', '9 days', '20 days')).toBe(1);
  expect(await ask('30 days', '9 days', '20 days')).toBe(0);
  expect(await ask('3 days', '9 days', '2 days')).toBe(0);
  expect(await ask('3 days', '1 day', '20 days')).toBe(0);
  expect(await ask('3 days', null, null)).toBe(0);
});

it('refuses a decision about a version of the record the reviewer did not see', async () => {
  await db.query(`insert into events(id,updated_at) values($1,'2026-12-26T10:00:00Z')`, [id(1)]);
  await db.query('insert into admin_review_cases(id,item) values($1,$2)', [
    id(7),
    { entity_id: id(1) },
  ]);
  const decide = (updated_at: string | null, action = 'approve') =>
    rows(`select api_private.decide_admin_review_case($1,$2,null,'f',false,$3) r`, [
      id(7),
      action,
      updated_at ? { record_version: { table: 'events', id: id(1), updated_at } } : {},
    ]);
  await expect(decide('2026-12-26T10:00:00+00:00')).resolves.toEqual([{ r: 'approve' }]);
  // A table without version access cannot be compared, so it does not block.
  await expect(
    rows(`select api_private.decide_admin_review_case($1,'approve',null,'f',false,$2) r`, [
      id(7),
      {
        record_version: {
          table: 'community_groups',
          id: id(1),
          updated_at: '2020-01-01T00:00:00Z',
        },
      },
    ]),
  ).resolves.toHaveLength(1);
  await expect(decide(null)).resolves.toHaveLength(1);
  await expect(decide('2026-12-26T09:00:00Z')).rejects.toThrow('This record changed');
  await expect(decide('2026-12-26T09:00:00Z', 'reject')).rejects.toThrow('This record changed');
  await expect(decide('2026-12-26T09:00:00Z', 'reopen')).resolves.toHaveLength(1);
});
