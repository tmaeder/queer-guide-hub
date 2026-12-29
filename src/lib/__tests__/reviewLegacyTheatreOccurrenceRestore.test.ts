import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798536549_review_legacy_theatre_occurrence_restore.sql',
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const city = '5761c6c4-3ed6-4429-832b-025e508db544',
  country = 'fd9997de-bf8f-49a5-a641-9240a39541ff';
it('actual reviewed restoration refuses stale, protected, ambiguous, unconfirmed and replayed actions; exact one-source restore and distinct decision are atomic', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
  grant usage on schema api_private to authenticated;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.actor',true),'')::uuid$$;
  create table public.user_roles(user_id uuid,role text);insert into user_roles values('${id(90)}','admin');
  create function api_private.assert_merge_admin() returns void language sql as $$select null::void$$;
  create function api_private.lock_content_identity(text,jsonb) returns void language sql as $$select null::void$$;
  create table entity_merge_audit(id uuid primary key,entity_type text,keep_id uuid,drop_id uuid,actor uuid,reparented jsonb,details jsonb,created_at timestamptz,undone_at timestamptz);
  create table events(id uuid primary key,duplicate_of_id uuid,slug text,title text,description text,event_type text,data_source text,external_id text,
   timezone text,start_date timestamptz,end_date timestamptz,date_status text,country text,city text,city_id uuid,country_id uuid,venue_id uuid,venue_name text,
   parent_event_id uuid,festival_id uuid,series_key text,is_recurring bool,is_public bool,safety_gated bool,gated_location_private bool,sensitivity_flags jsonb,
   review_status text,seo_indexable bool,status text,ticket_url text,updated_at timestamptz default now());
  create table venues(id uuid primary key,duplicate_of_id uuid,name text,city_id uuid,country_id uuid,category text,review_status text,seo_indexable bool,
   safety_gated bool,gated_location_private bool,closure_status text,closed_at timestamptz,closed_on date,sensitivity_flags jsonb,booking_url text,website text);
  create function public.venue_is_safety_gated(uuid,uuid,text,jsonb) returns bool language sql as $$select false$$;
  create function public.is_private_host_listing(text,text) returns bool language sql as $$select false$$;
  create table event_sources(id uuid primary key,event_id uuid references events(id),source_slug text,source_entity_id text,source_url text,
   payload jsonb,payload_hash text,is_primary bool,first_seen_at timestamptz,last_seen_at timestamptz,unique(source_slug,source_entity_id));
  create table event_slug_redirects(old_slug text primary key,event_id uuid references events(id),created_at timestamptz);
  create table event_attendees(event_id uuid);create table event_occurrences(master_event_id uuid);create table trip_places(event_id uuid);
  create table guide_picks(entity_type text,entity_id uuid);create table event_favorites(event_id uuid);create table travel_meet_plans(event_id uuid);
  create table event_dates(event_id uuid);create table event_quality_issues(event_id uuid,status text);
  create table dedup_review_queue(id uuid primary key default gen_random_uuid(),entity_type text,keep_id uuid,drop_id uuid,confidence numeric,
   reason text,source text,status text,reviewer_id uuid,reviewer_note text,reviewed_at timestamptz,decision_kind text);
  create function public.event_quality_findings(uuid) returns table(severity text) language sql stable as $$select 'critical' where current_setting('t.critical',true)='yes'$$;
  `);
    await db.exec(migration);
    await db.exec(migration);
    const manifest = (
      await db.query<{ n: number }>(
        'select count(*)::int n from api_private.legacy_theatre_restore_manifest($1)',
        ['e921c090-6f88-41c3-89b5-4375128732c4'],
      )
    ).rows[0];
    expect(manifest.n).toBe(1);
    expect(
      (
        await db.query<{ n: number }>(
          'select count(*)::int n from api_private.legacy_theatre_restore_manifest($1)',
          ['d0bc6df2-5241-417b-ba8a-ba97d76dbd76'],
        )
      ).rows[0].n,
    ).toBe(0);
    // Only the manifest fixture is substituted locally: real allowed IDs and
    // copyrighted publisher payload are not needed to exercise actual RPCs.
    const ext = 'kultur/fixture/2099-01-02/19:30',
      ownExt = 'kultur/fixture/2099-01-03/18:00';
    const source = `https://www.siegessaeule.de/termine/${ext}/`,
      ownUrl = `https://www.siegessaeule.de/termine/${ownExt}/`;
    const official = 'https://official.example/programme/fixture',
      localStart = '2099-01-02 19:30';
    const payload = (eid: string, url: string, start: string) => ({
      raw: { url },
      normalized: {
        sourceId: eid,
        metadata: { url },
        title: 'Fixture theatre',
        venue_name: 'Fixture stage',
        start_date: start,
        location: { city: 'Berlin', country: 'DE', timezone: 'Europe/Berlin' },
        ticket_url: null,
      },
    });
    await db.query(
      "insert into venues values($1,null,'Fixture stage',$2,$3,'theater','approved',true,false,false,'open',null,null,null,null,'https://official.example')",
      [id(4), city, country],
    );
    for (const [eid, dup, slug, entity, start, ticket] of [
      [id(1), null, 'fixture-keep', ownExt, '2099-01-03T18:00:00+01:00', null],
      [id(2), id(1), 'fixture-drop', ext, '2099-01-02T19:30:00+01:00', source],
    ]) {
      await db.query(
        "insert into events values($1,$2,$3,'Fixture theatre','Verified source description','theater','siegessaeule',$4,'Europe/Berlin',$5,null,'confirmed','DE','Berlin',$6,$7,$8,'Fixture stage',null,null,null,false,true,false,false,null,'approved',true,'active',$9,now())",
        [eid, dup, slug, entity, start, city, country, id(4), ticket],
      );
    }
    for (const [sid, eid, url, body] of [
      [id(5), ownExt, ownUrl, payload(ownExt, ownUrl, '2099-01-03T18:00:00+01:00')],
      [id(6), ext, source, payload(ext, source, '2099-01-02T19:30:00+01:00')],
    ]) {
      await db.query(
        "insert into event_sources values($1,$2,'siegessaeule',$3,$4,$5,encode(sha256(convert_to($5::jsonb::text,'UTF8')),'hex'),true,'2026-08-22T12:00:00Z','2026-08-22T12:00:00Z')",
        [sid, id(1), eid, url, body],
      );
    }
    const hash = (
      await db.query<{ payload_hash: string }>(
        'select payload_hash from event_sources where id=$1',
        [id(6)],
      )
    ).rows[0].payload_hash;
    await db.exec(`create or replace function api_private.legacy_theatre_restore_manifest(p_drop_id uuid)
   returns table(audit_id uuid,drop_id uuid,keep_id uuid,source_id uuid,payload_hash text,source_entity_id text,drop_slug text,title text,venue_id uuid,event_type text,local_start text,official_url text)
   language sql immutable set search_path='' as $$select '${id(3)}'::uuid,'${id(2)}'::uuid,'${id(1)}'::uuid,'${id(6)}'::uuid,
   '${hash}','${ext}','fixture-drop','Fixture theatre','${id(4)}'::uuid,'theater','${localStart}','${official}' where p_drop_id='${id(2)}'$$;`);
    const counts = {
      guide_picks: 0,
      trip_places: 0,
      dup_children: 0,
      event_sources: 1,
      event_attendees: 0,
      event_occurrences: 0,
    };
    await db.query(
      "insert into entity_merge_audit values($1,'event',$2,$3,null,$4,'{}','2026-08-23T06:15:00Z',null)",
      [id(3), id(1), id(2), counts],
    );
    await db.query(
      "insert into event_slug_redirects values('fixture-drop',$1,'2026-08-23T06:15:00Z')",
      [id(1)],
    );
    const preview = async () =>
      (
        await db.query<{ p: { eligible: boolean; fingerprint?: string; reason?: string } }>(
          'select public.review_legacy_theatre_restore_preview($1) p',
          [id(2)],
        )
      ).rows[0].p;
    const actor = async (n: number) => db.query("select set_config('t.actor',$1,false)", [id(n)]);
    const restore = (fingerprint: string, overrides: unknown[] = []) =>
      db.query(
        'select public.review_legacy_theatre_restore($1,$2,$3,$4,$5,$6,$7,$8) result',
        [
          id(2),
          id(6),
          fingerprint,
          official,
          localStart,
          'Verified title, venue and local time from the organizer.',
          true,
          true,
        ].map((v, i) => overrides[i] ?? v),
      );
    await actor(91);
    await db.exec('set role authenticated');
    await expect(preview()).rejects.toThrow(/administrator/);
    await actor(90);
    const ready = await preview();
    expect(ready.eligible).toBe(true);
    await expect(
      restore(ready.fingerprint!, [
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        false,
      ]),
    ).rejects.toThrow(/confirmation/);
    await expect(
      restore(ready.fingerprint!, [
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        false,
      ]),
    ).rejects.toThrow(/confirmation/);
    await expect(restore(ready.fingerprint!, [undefined, id(5)])).rejects.toThrow(/manifest/);
    await expect(
      restore(ready.fingerprint!, [undefined, undefined, undefined, 'https://wrong.example/']),
    ).rejects.toThrow(/manifest/);
    await expect(
      restore(ready.fingerprint!, [undefined, undefined, undefined, undefined, '2099-01-01 19:30']),
    ).rejects.toThrow(/manifest/);
    await db.exec('reset role');
    await db.query('update events set gated_location_private=true where id=$1', [id(2)]);
    expect((await preview()).reason).toBe('event_identity_or_public_safety_changed');
    await db.query('update events set gated_location_private=false where id=$1', [id(2)]);
    await db.query("update event_sources set payload_hash='changed' where id=$1", [id(6)]);
    expect((await preview()).reason).toBe('exact_original_receipt_changed');
    await db.query('update event_sources set payload_hash=$1 where id=$2', [hash, id(6)]);
    await db.exec(
      "update event_slug_redirects set created_at='2026-08-22' where old_slug='fixture-drop'",
    );
    expect((await preview()).reason).toBe('redirect_history_ambiguous');
    await db.exec("update event_slug_redirects set created_at='2026-08-23T06:15:00Z'");
    await db.query('insert into event_attendees values($1)', [id(1)]);
    expect((await preview()).reason).toBe('additional_dependencies_or_pair_decision');
    await db.exec('delete from event_attendees');
    await db.query("update events set description='Intervening editorial change' where id=$1", [
      id(2),
    ]);
    await expect(restore(ready.fingerprint!)).rejects.toThrow(/changed/);
    const current = await preview();
    expect(current.eligible).toBe(true);
    await db.exec("select set_config('t.critical','yes',false);set role authenticated");
    await expect(restore(current.fingerprint!)).rejects.toThrow(/postcondition/);
    await db.exec("reset role;select set_config('t.critical','no',false)");
    expect(
      (await db.query('select event_id from event_sources where id=$1', [id(6)])).rows[0],
    ).toEqual({ event_id: id(1) });
    expect(
      (await db.query('select duplicate_of_id,ticket_url from events where id=$1', [id(2)]))
        .rows[0],
    ).toEqual({ duplicate_of_id: id(1), ticket_url: source });
    expect((await db.query('select undone_at from entity_merge_audit')).rows[0]).toEqual({
      undone_at: null,
    });
    expect((await db.query('select count(*)::int n from dedup_review_queue')).rows[0]).toEqual({
      n: 0,
    });
    await db.exec('set role authenticated');
    await expect(
      db.query('select * from api_private.legacy_theatre_occurrence_restorations'),
    ).rejects.toThrow(/permission denied/);
    expect((await restore(current.fingerprint!)).rows[0]).toMatchObject({
      result: { restored: true, drop_id: id(2), source_id: id(6) },
    });
    await db.exec('reset role');
    expect(
      (await db.query('select event_id,payload_hash from event_sources where id=$1', [id(6)]))
        .rows[0],
    ).toEqual({ event_id: id(2), payload_hash: hash });
    expect(
      (await db.query('select event_id from event_sources where id=$1', [id(5)])).rows[0],
    ).toEqual({ event_id: id(1) });
    expect(
      (
        await db.query('select duplicate_of_id,ticket_url,description from events where id=$1', [
          id(2),
        ])
      ).rows[0],
    ).toEqual({
      duplicate_of_id: null,
      ticket_url: null,
      description: 'Intervening editorial change',
    });
    expect((await db.query('select count(*)::int n from event_slug_redirects')).rows[0]).toEqual({
      n: 0,
    });
    expect(
      (await db.query('select reviewer_id,decision_kind,status from dedup_review_queue')).rows[0],
    ).toEqual({ reviewer_id: id(90), decision_kind: 'human_distinct', status: 'rejected' });
    expect(
      (
        await db.query(
          'select audit_id,source_id,original_ticket_url from api_private.legacy_theatre_occurrence_restorations',
        )
      ).rows[0],
    ).toEqual({ audit_id: id(3), source_id: id(6), original_ticket_url: source });
    expect((await preview()).eligible).toBe(false);
    await expect(restore(current.fingerprint!)).rejects.toThrow(/changed/);
    await db.exec('set role anon');
    await expect(preview()).rejects.toThrow(/permission denied/);
  } finally {
    await db.close();
  }
}, 30000);

