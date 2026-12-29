import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798536540_lila_programme_occurrence_insert_hold.sql',
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const raw = {
  method: 'structured',
  scan: {
    website: 'https://lilaqueerfestival.ch/',
    edition_id: id(1),
    festival_id: id(2),
    city: 'Zürich',
    country: 'CH',
  },
  event: {
    sourceKey: '59127',
    title: 'Example Artist',
    start: '2026-09-11T17:00:00.000Z',
    end: '2026-09-11T17:50:00.000Z',
    url: 'https://lilaqueerfestival.ch/programm/example-artist',
    venueName: 'Stage: Aktionshalle',
    description: null,
  },
};
const norm = {
  title: raw.event.title,
  website: raw.event.url,
  start_date: raw.event.start,
  end_date: raw.event.end,
  venue_name: raw.event.venueName,
  parent_event_id: id(1),
  location: { city: 'Zürich', country: 'CH' },
  metadata: {
    source: 'festival-programme',
    url: raw.event.url,
    extraction_method: 'structured',
    edition_candidate: false,
    edition_id: id(1),
    festival_id: id(2),
  },
};
it('prevents actual insert fallback for exact native programme child, preserves existing source/parent and separates altered occurrences', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create role anon;create role authenticated;create role service_role;
 create table festivals(id uuid primary key,merged_into_id uuid,website text);
 create table venues(id uuid primary key,name text,duplicate_of_id uuid,city_id uuid,country_id uuid,review_status text,seo_indexable bool,safety_gated bool,gated_location_private bool);
 create table events(id uuid primary key default gen_random_uuid(),festival_id uuid,parent_event_id uuid,duplicate_of_id uuid,is_public bool default true,safety_gated bool default false,review_status text default 'approved',country text,city text,city_id uuid,country_id uuid,title text,website text,start_date timestamptz,end_date timestamptz,status text default 'completed',venue_name text,venue_id uuid,description text);
 create table event_sources(event_id uuid,source_slug text,source_entity_id text,source_url text,payload jsonb);
 create table ingestion_staging(id uuid primary key,source_name text,source_entity_id text,target_table text,disposition text,raw_data jsonb,normalized_data jsonb,review_status text,reviewed_by uuid,updated_at timestamptz default now(),target_record_id uuid,dedup_match_id uuid);
 create table ingestion_events(staging_id uuid,stage text,new_status text,actor text,payload jsonb);
 create table admin_review_cases(id uuid primary key,fingerprint text,item jsonb);
 create function public.normalize_name(text) returns text language sql immutable as $$select lower($1)$$;
 insert into festivals values('${id(2)}',null,'https://lilaqueerfestival.ch/');
 insert into venues values('${id(3)}','Rote Fabrik',null,'${id(4)}','${id(5)}','approved',true,false,false);
 insert into events(id,festival_id,country,city,city_id,country_id,title) values('${id(1)}','${id(2)}','CH','Zürich','${id(4)}','${id(5)}','Lila Festival');
 insert into events(id,parent_event_id,country,city,city_id,country_id,title,website,start_date,end_date,venue_name,venue_id,description) values('${id(6)}','${id(1)}','CH','Zürich','${id(4)}','${id(5)}','Example Artist','${raw.event.url}','${raw.event.start}','${raw.event.end}','Rote Fabrik – Stage: Aktionshalle','${id(3)}','Original editorial description');
 create function public.commit_event_staging_item(p_staging_id uuid,p_actor text default 'pipeline-commit') returns table(event_id uuid,action text) language plpgsql as $f$
 declare v_stage record;v_existing_id uuid;v_result_id_dummy uuid;
  --  v_result_id   UUID;
  v_result_id   UUID;
 begin
  select * into v_stage from public.ingestion_staging where id=p_staging_id for update;
  if v_stage.disposition in('inserted','updated','committed','rejected') then event_id:=v_stage.target_record_id;action:='noop';return next;return;end if;
  -- The existing resolver intentionally does not equate two different venue names.
  select es.event_id into v_existing_id from public.event_sources es where es.source_slug=v_stage.source_name and es.source_entity_id=v_stage.source_entity_id;
  IF v_existing_id IS NULL THEN
    INSERT INTO public.events (title,parent_event_id,website,start_date,end_date,venue_name) values(v_stage.normalized_data->>'title',(v_stage.normalized_data->>'parent_event_id')::uuid,v_stage.normalized_data->>'website',(v_stage.normalized_data->>'start_date')::timestamptz,(v_stage.normalized_data->>'end_date')::timestamptz,v_stage.normalized_data->>'venue_name') returning id into v_result_id;
    action:='inserted';
  else v_result_id:=v_existing_id;action:='updated';end if;
  insert into public.event_sources values(v_result_id,v_stage.source_name,v_stage.source_entity_id,v_stage.normalized_data->>'website',v_stage.raw_data);
  update public.ingestion_staging set disposition=action,target_record_id=v_result_id where id=p_staging_id;
  event_id:=v_result_id;return next;return;
 end $f$;
 create function public.commit_event_staging_batch(p_limit integer default 50) returns int language plpgsql as $f$
 declare v_selector text;n integer;
 begin v_selector:=$selector$
    SELECT count(*)::int FROM public.ingestion_staging WHERE target_table='events'
      AND disposition IN ('pending','approved')
      AND review_status in('auto','approved')
 $selector$;execute v_selector into n;return n;end $f$;
 create function api_private.jev_context(p_case uuid,p_lock bool default false) returns jsonb language plpgsql as $f$
 declare c public.admin_review_cases;q text;s jsonb;
 begin select * into c from public.admin_review_cases where id=p_case;q:=c.item->>'queue_type';select to_jsonb(r) into s from public.ingestion_staging r where id=(c.item->>'id')::uuid;
 if q='staging' then
  return '{"candidates":[{"id":"approve"}]}'::jsonb;end if;return '{}';end $f$;
 create function api_private.review_job_reason_needs_input(p_status text,p_attempts integer,p_reason text) returns boolean language sql immutable return coalesce(p_status='blocked' and p_reason=any(array['city_lifecycle_requires_human_review'::text]),false);
 create function api_private.run_review_autonomy(p_limit integer,p_dry_run boolean) returns int language plpgsql as $f$
 declare n integer;
 begin select count(*)::int into n from public.ingestion_staging s where s.disposition='pending'
    and (s.source_name is distinct from 'festival-programme' or coalesce(s.raw_data->>'method','') <> 'text');return n;end $f$;`);
    await db.exec(migration);
    await db.exec(migration);
    const installed = (
      await db.query<{ definition: string }>(
        "select pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure) definition",
      )
    ).rows[0].definition;
    expect(installed).toContain('--  v_result_id   UUID;');
    expect(installed).toContain('v_lila_hold jsonb;');

    const add = (
      n: number,
      r: object = raw,
      a: object = norm,
      review = 'auto',
      reviewer: string | null = null,
      source = 'festival-programme',
      native = id(1) + '|native|59127',
    ) =>
      db.query(
        "insert into ingestion_staging(id,source_name,source_entity_id,target_table,disposition,raw_data,normalized_data,review_status,reviewed_by,dedup_match_id) values($1,$2,$3,'events','pending',$4,$5,$6,$7,$8)",
        [id(n), source, native, r, a, review, reviewer, id(6)],
      );
    const context = async (n: number) =>
      (
        await db.query<{ hold: object | null }>(
          'select api_private.lila_programme_occurrence_hold($1) hold',
          [id(n)],
        )
      ).rows[0].hold;
    const commit = async (n: number) =>
      (
        await db.query<{ action: string; event_id: string | null }>(
          'select * from public.commit_event_staging_item($1)',
          [id(n)],
        )
      ).rows[0];
    await add(10);
    await add(11, raw, norm, 'approved', id(900));
    const before = (await db.query(`select to_jsonb(e) e from events e where id='${id(6)}'`))
      .rows[0];
    expect(await context(10)).toMatchObject({
      reason: 'lila_programme_occurrence_requires_identity_review',
      candidate_ids: [id(6)],
    });
    expect(await commit(10)).toEqual({ action: 'deferred', event_id: null });
    expect(await commit(11)).toEqual({ action: 'deferred', event_id: null });
    expect(await commit(11)).toEqual({ action: 'deferred', event_id: null });
    expect(
      (
        await db.query(
          'select review_status,reviewed_by,disposition from ingestion_staging order by id',
        )
      ).rows,
    ).toEqual([
      { review_status: 'pending_review', reviewed_by: null, disposition: 'pending' },
      { review_status: 'approved', reviewed_by: id(900), disposition: 'pending' },
    ]);
    expect((await db.query('select count(*)::int n from ingestion_events')).rows[0]).toEqual({
      n: 2,
    });
    expect((await db.query('select public.commit_event_staging_batch(100) n')).rows[0]).toEqual({
      n: 0,
    });
    expect((await db.query('select api_private.run_review_autonomy(100,false) n')).rows[0]).toEqual(
      { n: 0 },
    );
    await db.query('insert into admin_review_cases values($1,$2,$3)', [
      id(20),
      'fingerprint',
      { queue_type: 'staging', id: id(10) },
    ]);
    expect(
      (await db.query<{ c: object }>('select api_private.jev_context($1,false) c', [id(20)]))
        .rows[0].c,
    ).toMatchObject({
      blocker: 'lila_programme_occurrence_requires_identity_review',
      candidates: [],
    });
    expect(
      (await db.query(`select to_jsonb(e) e from events e where id='${id(6)}'`)).rows[0],
    ).toEqual(before);
    expect((await db.query('select count(*)::int n from events')).rows[0]).toEqual({ n: 2 });
    expect((await db.query('select count(*)::int n from event_sources')).rows[0]).toEqual({ n: 0 });
    const shifted = {
      ...raw,
      event: {
        ...raw.event,
        sourceKey: '59128',
        start: '2026-09-12T17:00:00.000Z',
        end: '2026-09-12T17:50:00.000Z',
      },
    };
    await add(
      12,
      shifted,
      { ...norm, start_date: shifted.event.start, end_date: shifted.event.end },
      'auto',
      null,
      'festival-programme',
      id(1) + '|native|59128',
    );
    expect(await context(12)).toBeNull();
    expect((await commit(12)).action).toBe('inserted');
    await add(
      13,
      { ...raw, event: { ...raw.event, venueName: 'Stage: Fabriktheater' } },
      { ...norm, venue_name: 'Stage: Fabriktheater' },
    );
    expect(await context(13)).toMatchObject({
      reason: 'lila_programme_occurrence_requires_identity_review',
    });
    await add(
      14,
      { ...raw, event: { ...raw.event, url: 'https://lilaqueerfestival.ch/programm/different' } },
      {
        ...norm,
        website: 'https://lilaqueerfestival.ch/programm/different',
        metadata: { ...norm.metadata, url: 'https://lilaqueerfestival.ch/programm/different' },
      },
    );
    expect(await context(14)).toBeNull();
    await add(15, { ...raw, event: { ...raw.event, sourceKey: 'wrong' } }, norm);
    expect(await context(15)).toBeNull();
    await add(16, raw, { ...norm, parent_event_id: id(99) });
    expect(await context(16)).toBeNull();
    await add(17, raw, norm, 'auto', null, 'outxout');
    expect(await context(17)).toBeNull();
    // A protected candidate cannot be projected in the guard, and stale evidence is not used.
    await db.exec(`update events set safety_gated=true where id='${id(6)}'`);
    expect(await context(10)).toBeNull();
    await db.exec(`update events set safety_gated=false where id='${id(6)}'`);
    // A changed material capture remains in review with its own evidence, not discarded.
    await add(
      19,
      { ...raw, event: { ...raw.event, description: 'new material evidence' } },
      { ...norm, description: 'new material evidence' },
    );
    const hold19 = await context(19);
    expect(hold19).not.toBeNull();
    expect(hold19).not.toEqual(await context(10));
    expect(await commit(19)).toEqual({ action: 'deferred', event_id: null });
    expect(
      (
        await db.query(
          `select raw_data#>>'{event,description}' description, review_status from ingestion_staging where id='${id(19)}'`,
        )
      ).rows[0],
    ).toEqual({ description: 'new material evidence', review_status: 'pending_review' });
    // Once an exact source receipt exists, ordinary valid enrichment proceeds (no automatic merge).
    await db.query('insert into event_sources values($1,$2,$3,$4,$5)', [
      id(6),
      'festival-programme',
      id(1) + '|native|59127',
      raw.event.url,
      raw,
    ]);
    await add(
      18,
      { ...raw, event: { ...raw.event, description: 'new evidence' } },
      { ...norm, description: 'new evidence' },
    );
    expect(await context(18)).toBeNull();
    expect(await commit(18)).toEqual({ action: 'updated', event_id: id(6) });
    expect(
      (
        await db.query(
          `select has_function_privilege('authenticated','api_private.lila_programme_occurrence_hold(uuid)','execute') x`,
        )
      ).rows[0],
    ).toEqual({ x: false });
  } finally {
    await db.close();
  }
}, 30000);

