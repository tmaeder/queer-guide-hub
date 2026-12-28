import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798492300_bearadise_guide_programme_membership.sql',
  'utf8',
);
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const guide = 'https://bearadisemx.com/en/bear-week',
  dedicated = 'https://bearadisemx.com/en/festivals/ibff';
const event = {
  title: 'Roughhouse',
  start: '2027-01-25T22:00:00-06:00',
  end: '2027-01-26T03:00:00-06:00',
  venueName: 'Industry Nightclub',
  url: guide,
  sourcePage: guide,
  publisherOrganizers: [
    { name: 'Bearadise', url: 'https://bearadisemx.com' },
    { name: 'Industry Nightclub', url: 'https://industryclubpv.com/' },
  ],
};
const scan = {
  festival_id: id(1),
  edition_id: id(2),
  website: dedicated,
  start_date: '2027-01-22',
  end_date: '2027-01-31',
};
const membership = {
  policy: 'bearadise_ibff_guide:v1',
  status: 'verified',
  guide_url: guide,
  intended_festival_id: id(1),
  intended_edition_id: id(2),
  organizers: event.publisherOrganizers,
  dedicated: {
    url: dedicated,
    edition_start: '2027-01-22',
    edition_end: '2027-01-31',
    row: {
      title: 'Roughhouse',
      date: '2027-01-25',
      start: '2027-01-26T04:00:00Z',
      end: '2027-01-26T09:00:00Z',
      venue: 'Industry Nightclub',
      published_day: 'Mon Jan 25',
      published_clock: '10:00 PM – 3:00 AM · Industry Nightclub',
    },
  },
};
const raw = { event, scan, membership, method: 'structured' };
const norm = {
  title: event.title,
  name: event.title,
  start_date: event.start,
  end_date: event.end,
  venue_name: event.venueName,
  website: guide,
  parent_event_id: id(2),
  metadata: {
    source: 'festival-programme',
    url: guide,
    extraction_method: 'structured',
    festival_id: id(1),
    edition_id: id(2),
    edition_candidate: false,
    programme_membership: membership,
  },
};
it('proof-gates actual commit entry before any canonical date or parent change and excludes machine review of mixed guide', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create role anon;create role authenticated;create role service_role;
 create table pipeline_explanations(key text primary key,title text,body text,what_now text,severity text,active bool default true);
 create table festivals(id uuid primary key,listed bool,merged_into_id uuid,website text);
 create table events(id uuid primary key,festival_id uuid,start_date timestamptz,end_date timestamptz,parent_event_id uuid,duplicate_of_id uuid);
 create table ingestion_staging(id uuid primary key,source_name text,source_type text,raw_data jsonb,normalized_data jsonb,target_table text,disposition text,target_record_id uuid);
 create table admin_review_cases(id uuid primary key,fingerprint text,item jsonb);
 insert into festivals values('${id(1)}',true,null,'${dedicated}');
 insert into events values('${id(2)}','${id(1)}','2027-01-22T00:00:00Z','2027-01-31T00:00:00Z',null,null);
 insert into events values('${id(3)}',null,'2027-01-26T04:45:00Z','2027-01-26T09:00:00Z','${id(9)}',null);
 create function public.commit_event_staging_item(p_staging_id uuid,p_actor text default 'pipeline-commit') returns table(event_id uuid,action text) language plpgsql as $f$
 declare v_stage record;v_norm jsonb;
 begin
  select * into v_stage from public.ingestion_staging where id=p_staging_id for update;
  if v_stage.disposition in('inserted','updated','committed','rejected') then event_id:=v_stage.target_record_id;action:='noop';return next;return;end if;
  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);
  -- Simulates the existing commit's first canonical time update and parent write.
  update public.events set start_date=(v_norm->>'start_date')::timestamptz,parent_event_id=(v_norm->>'parent_event_id')::uuid where id='${id(3)}';
  update public.ingestion_staging set disposition='updated' where id=p_staging_id;
  event_id:='${id(3)}';action:='updated';return next;return;
 end $f$;
 create function public.commit_event_staging_batch(p_limit integer default 50) returns int language plpgsql as $f$
 declare v_selector text;n integer;
 begin
 v_selector:=$selector$
    SELECT count(*)::int FROM public.ingestion_staging
    WHERE target_table = 'events'
      AND disposition IN ('pending','approved')
$selector$;
 execute v_selector into n;return n;
 end $f$;
 create function api_private.jev_context(p_case uuid,p_lock bool default false) returns jsonb language plpgsql as $f$
 declare c public.admin_review_cases;q text;s jsonb;
 begin
 select * into c from public.admin_review_cases where id=p_case;
 q:=c.item->>'queue_type';
 select to_jsonb(r) into s from public.ingestion_staging r where id=(c.item->>'id')::uuid;
 if q='staging' then
  return '{"candidates":[{"id":"approve"}]}'::jsonb;
 end if;
 return '{}';
 end $f$;
 create function api_private.review_job_reason_needs_input(p_status text,p_attempts integer,p_reason text) returns boolean language sql immutable return coalesce(p_status='blocked' and p_reason=any(array['city_lifecycle_requires_human_review'::text]),false);
 create function api_private.run_review_autonomy(p_limit integer,p_dry_run boolean) returns int language plpgsql as $f$
 declare n integer;
 begin
 select count(*)::int into n from public.ingestion_staging s where s.disposition='pending'
    and (s.source_name is distinct from 'festival-programme'
     or coalesce(s.raw_data->>'method',s.normalized_data->'metadata'->>'extraction_method','') <> 'text');
 return n;
 end $f$;
 `);
    await db.exec(migration);
    await db.exec(migration);
    const add = (r: object, n: object, source = 'festival-programme') =>
      db.query("insert into ingestion_staging values($1,$2,$2,$3,$4,'events','pending',null)", [
        id(4),
        source,
        r,
        n,
      ]);
    const hold = async (r: object, n: object, source = 'festival-programme') =>
      (
        await db.query<{ held: boolean }>(
          'select api_private.bearadise_programme_membership_held($1,$2,$3) held',
          [source, r, n],
        )
      ).rows[0].held;
    expect(await hold(raw, norm)).toBe(false);
    expect((await db.query('select key,severity,active from pipeline_explanations')).rows).toEqual([
      {
        key: 'pipeline-validate:W_FESTIVAL_PROGRAMME_PROMOTER_MEMBERSHIP',
        severity: 'warning',
        active: true,
      },
    ]);

    expect(
      (
        await db.query(
          "select api_private.review_job_reason_needs_input('blocked',1,'festival_programme_membership_requires_review') held",
        )
      ).rows,
    ).toEqual([{ held: true }]);
    expect(await hold({ ...raw, membership: undefined }, norm)).toBe(true);
    expect(
      await hold(
        {
          ...raw,
          event: {
            ...event,
            publisherOrganizers: [{ name: 'Beef Dip', url: 'https://beefdip.com/' }],
          },
        },
        norm,
      ),
    ).toBe(true);
    const invalidMembership = {
      ...membership,
      organizers: [{ name: 'Beef Dip', url: 'https://beefdip.com/' }],
    };
    expect(
      await hold(
        {
          ...raw,
          event: { ...event, publisherOrganizers: invalidMembership.organizers },
          membership: invalidMembership,
        },
        { ...norm, metadata: { ...norm.metadata, programme_membership: invalidMembership } },
      ),
    ).toBe(true);
    const wrongDate = {
      ...membership,
      dedicated: {
        ...membership.dedicated,
        row: { ...membership.dedicated.row, start: '2027-01-26T04:45:00Z' },
      },
    };
    expect(
      await hold(
        { ...raw, membership: wrongDate },
        { ...norm, metadata: { ...norm.metadata, programme_membership: wrongDate } },
      ),
    ).toBe(true);
    expect(await hold(raw, { ...norm, parent_event_id: id(9) })).toBe(true);
    expect(await hold(raw, { ...norm, start_date: '2027-01-25T22:45:00-06:00' })).toBe(true);
    expect(await hold(raw, { ...norm, venue_name: 'Other Venue' })).toBe(true);
    expect(
      await hold(
        { ...raw, scan: { ...scan, website: 'https://bearadisemx.com/en/festivals/bear-pride' } },
        norm,
      ),
    ).toBe(true);
    await db.exec('update festivals set listed=false');
    expect(await hold(raw, norm)).toBe(true);
    await db.exec('update festivals set listed=true');
    const legacy = {
      event: { ...event, sourcePage: undefined, publisherOrganizers: undefined },
      scan,
      method: 'structured',
    };
    await add(legacy, { ...norm, metadata: { ...norm.metadata, programme_membership: undefined } });
    await db.query('insert into admin_review_cases values($1,$2,$3)', [
      id(5),
      'fp',
      { queue_type: 'staging', id: id(4) },
    ]);
    const canonical = (
      await db.query('select to_jsonb(e) value from events e where id=$1', [id(3)])
    ).rows[0];
    const stage = (await db.query('select to_jsonb(s) value from ingestion_staging s')).rows[0];
    expect(
      (await db.query('select * from public.commit_event_staging_item($1)', [id(4)])).rows,
    ).toEqual([{ event_id: null, action: 'deferred' }]);
    expect(
      (await db.query('select to_jsonb(e) value from events e where id=$1', [id(3)])).rows[0],
    ).toEqual(canonical);
    expect((await db.query('select to_jsonb(s) value from ingestion_staging s')).rows[0]).toEqual(
      stage,
    );
    expect((await db.query('select public.commit_event_staging_batch(10) n')).rows).toEqual([
      { n: 0 },
    ]);
    expect((await db.query('select api_private.run_review_autonomy(10,false) n')).rows).toEqual([
      { n: 0 },
    ]);
    expect(
      (await db.query('select api_private.jev_context($1) value', [id(5)])).rows[0],
    ).toMatchObject({
      value: {
        blocker: 'festival_programme_membership_requires_review',
        candidates: [],
        record: null,
        urls: [],
      },
    });
    await db.exec("update ingestion_staging set disposition='committed'");
    expect(
      (await db.query('select * from public.commit_event_staging_item($1)', [id(4)])).rows,
    ).toEqual([{ event_id: null, action: 'noop' }]);
    await db.query(
      "update ingestion_staging set disposition='pending',raw_data=$1,normalized_data=$2",
      [raw, norm],
    );
    expect((await db.query('select public.commit_event_staging_batch(10) n')).rows).toEqual([
      { n: 1 },
    ]);
    expect((await db.query('select api_private.run_review_autonomy(10,false) n')).rows).toEqual([
      { n: 1 },
    ]);
    expect(
      (await db.query('select api_private.jev_context($1) value', [id(5)])).rows[0],
    ).toMatchObject({ value: { candidates: [{ id: 'approve' }] } });
    expect(
      (await db.query('select * from public.commit_event_staging_item($1)', [id(4)])).rows,
    ).toEqual([{ event_id: id(3), action: 'updated' }]);
    expect(
      await hold(
        { event: { url: 'https://aspen.example/programme' } },
        { metadata: { url: 'https://aspen.example/programme' } },
      ),
    ).toBe(false);
    expect(await hold(raw, norm, 'another-source')).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);
