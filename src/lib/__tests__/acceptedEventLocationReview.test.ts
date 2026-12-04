import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const readMigration = (name: string) =>
  readFileSync(resolve(process.cwd(), 'supabase/migrations', name), 'utf8');
const migration = readMigration('99991796395491_accepted_event_location_reviews.sql');
const prior = readMigration('99991796037874_automation_backlog_blockers.sql');
const start = prior.indexOf(
  'CREATE OR REPLACE FUNCTION public.reconcile_event_venue_link_reviews()',
);
const end = 'END; $function$;';
// Exercise the native producer, including its subsequently deployed label guard.
const producer = prior
  .slice(start, prior.indexOf(end, start) + end.length)
  .replace('e.external_id,e.address FROM', 'e.external_id,e.address,e.city_id,e.country_id FROM')
  .replace(
    'v_event.address) THEN CONTINUE;END IF;',
    'v_event.address) OR api_private.event_location_label_kind(v_event.venue_name,v_event.address,v_event.city_id,v_event.country_id) IS NOT NULL THEN CONTINUE;END IF;',
  );
const eventId = '00000000-0000-0000-0000-000000000001';
let db: PGlite;
beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create schema api_private;
    create role anon; create role authenticated; create role service_role;
    create table events (
      id uuid primary key,title text,description text,address text,venue_name text,
      venue_id uuid,city_id uuid,country_id uuid,latitude numeric,longitude numeric,
      start_date timestamptz,end_date timestamptz,data_source text,external_id text,
      website text,ticket_url text,field_provenance jsonb,is_public boolean default true,
      duplicate_of_id uuid,updated_at timestamptz,images text[]
    );
    create table event_quality_issues (
      id uuid default gen_random_uuid(),event_id uuid,issue_code text,status text,
      evidence jsonb,evidence_hash text,reviewed_at timestamptz,reviewed_by uuid,
      resolved_at timestamptz,resolution text
    );
    create table review_queue (
      id uuid default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,
      status text,details jsonb,resolved_by uuid,resolved_at timestamptz
    );
    create table admin_automations(slug text,action jsonb);
    create table event_sources(event_id uuid,source_slug text,source_entity_id text,
      payload_hash text,is_primary boolean,updated_at timestamptz);
    create function api_private.event_has_verified_nonfixed_location(uuid,jsonb)
      returns boolean language sql as 'select false';
    create function api_private.event_location_label_kind(text,text,uuid,uuid)
      returns text language sql as 'select null::text';
  `);
  for (const name of [
    'event_source_lists_multiple_venues',
    'event_source_confirms_park_location',
    'event_source_confirms_ticketmaster_location',
  ]) {
    await db.exec(
      `create function api_private.${name}(uuid,text,text,text,text) returns boolean language sql as 'select false'`,
    );
  }
  await db.exec(producer);
  await db.exec(migration);
});
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec(
    'truncate events,event_quality_issues,review_queue,admin_automations,event_sources',
  );
  await db.query(
    `insert into events(id,title,venue_name,city_id,start_date,address,field_provenance)
    values($1,'Meeting','Fourrunner Quad','00000000-0000-0000-0000-000000000002',
      now()+interval '1 month','Meeting point','{}')`,
    [eventId],
  );
  await db.exec("insert into admin_automations values('event_venue_link','{}')");
});
const accept = () =>
  db.query(
    `insert into event_quality_issues
  (event_id,issue_code,status,evidence,evidence_hash,reviewed_at,resolution)
  select id,'NAMED_VENUE_UNLINKED','accepted',
    jsonb_build_object('venue_name',venue_name,'city_id',city_id),
    md5(jsonb_build_object('venue_name',venue_name,'city_id',city_id)::text),now(),
    'Official programme specifies a meeting point; preserve it without guessing a venue.'
  from events where id=$1`,
    [eventId],
  );
const pending = (details: Record<string, unknown> = { source: 'venue_quality_v2' }) =>
  db.query(
    `insert into review_queue
  (entity_type,entity_id,review_type,status,details) values('event',$1,'venue_link_candidate','pending',$2)`,
    [eventId, JSON.stringify(details)],
  );
const reconcile = () =>
  db.query<{ result: { inserted: number; resolved: number } }>(
    'select reconcile_event_venue_link_reviews() as result',
  );
const cases = () =>
  db.query<{ status: string; details: Record<string, unknown> }>(
    'select status,details from review_queue',
  );
const accepted = () =>
  db.query<{ result: boolean }>(
    'select api_private.event_has_accepted_location_review($1) as result',
    [eventId],
  );

describe('accepted event location reviews', () => {
  it('does not recreate unchanged decisions over repeated runs', async () => {
    await accept();
    for (let i = 0; i < 3; i++) expect((await reconcile()).rows[0].result.inserted).toBe(0);
    expect((await cases()).rows).toEqual([]);
  });
  it('closes duplicate automatic cases and counts resolutions', async () => {
    await accept();
    await pending();
    expect((await reconcile()).rows[0].result.resolved).toBe(1);
    expect((await cases()).rows[0]).toMatchObject({
      status: 'resolved',
      details: { resolution: 'accepted_location_evidence_unchanged' },
    });
    await reconcile();
    expect((await cases()).rows).toHaveLength(1);
  });
  it.each([
    'manual_hold',
    'manual_review_required',
    'requires_confirm',
    'force_review',
    'human_reviewed',
    'hard_blocker',
  ])('preserves queue %s', async (flag) => {
    await accept();
    await pending({ source: 'venue_quality_v2', [flag]: true });
    await reconcile();
    expect((await cases()).rows[0].status).toBe('pending');
  });
  it('preserves reviewer-marked and non-automatic cases', async () => {
    await accept();
    await pending();
    await db.exec("update review_queue set resolved_by='00000000-0000-0000-0000-000000000003'");
    await reconcile();
    expect((await cases()).rows[0].status).toBe('pending');
    await db.exec("update review_queue set resolved_by=null,details='{}'");
    await reconcile();
    expect((await cases()).rows[0].status).toBe('pending');
  });
  it.each(['manual_hold', 'manual_review_required', 'governance_resolution', 'hard_blocker'])(
    'does not suppress issue with %s',
    async (flag) => {
      await accept();
      await db.query(
        'update event_quality_issues set evidence=evidence||jsonb_build_object($1::text,true)',
        [flag],
      );
      await reconcile();
      expect((await cases()).rows[0].status).toBe('pending');
    },
  );
  it('does not suppress conflicting open issues', async () => {
    await accept();
    await db.query(
      "insert into event_quality_issues(event_id,issue_code,status) values($1,'NAMED_VENUE_UNLINKED','open')",
      [eventId],
    );
    await reconcile();
    expect((await cases()).rows[0].status).toBe('pending');
  });
  it.each(['reviewed_at=null', "resolution=''", "evidence_hash='stale'", "status='resolved'"])(
    'requires explicit current decision: %s',
    async (change) => {
      await accept();
      await db.exec(`update event_quality_issues set ${change}`);
      expect((await accepted()).rows[0].result).toBe(false);
      await reconcile();
      expect((await cases()).rows[0].status).toBe('pending');
    },
  );
  it.each([
    "address='New address'",
    "venue_name='Different meeting point'",
    'city_id=null',
    "country_id='00000000-0000-0000-0000-000000000003'",
    'latitude=20',
    'longitude=30',
    "start_date=start_date+interval '1 day'",
    "end_date=now()+interval '2 months'",
    "data_source='new-source'",
    "external_id='new-source-item'",
    "website='https://source.test/new'",
    "ticket_url='https://tickets.test/new'",
    "description='Exact location now available'",
    "title='Different occurrence'",
    `field_provenance='{"source":{"payload_hash":"changed"}}'::jsonb`,
  ])('reopens after changed evidence: %s', async (change) => {
    await accept();
    await db.exec(`update events set ${change}`);
    expect((await accepted()).rows[0].result).toBe(false);
    const issue = (
      await db.query<{ status: string; resolution: string; resolved_at: string }>(
        'select status,resolution,resolved_at from event_quality_issues',
      )
    ).rows[0];
    expect(issue.status).toBe('resolved');
    expect(issue.resolution).toContain('Official programme');
    expect(issue.resolved_at).not.toBeNull();
    await reconcile();
    expect((await cases()).rows[0].status).toBe('pending');
  });
  it('retains acceptance through unrelated changes and no-op source updates', async () => {
    await accept();
    await db.exec(
      "update events set images=array['https://images.test/new'],updated_at=now(),address=address,field_provenance=field_provenance",
    );
    expect((await accepted()).rows[0].result).toBe(true);
    await reconcile();
    expect((await cases()).rows).toEqual([]);
  });
  it('ignores image provenance and source refresh metadata but detects changed source hashes', async () => {
    await db.exec(
      `update events set field_provenance='{"source":{"payload_hash":"same","at":"old"}}'`,
    );
    await accept();
    await db.exec(
      `update events set field_provenance='{"source":{"payload_hash":"same","at":"new"},"images":{"value":"new-image"}}'`,
    );
    expect((await accepted()).rows[0].result).toBe(true);
    await db.exec(
      `update events set field_provenance='{"source":{"payload_hash":"changed","at":"new"}}'`,
    );
    expect((await accepted()).rows[0].result).toBe(false);
  });
  it('handles null and scalar provenance values safely', async () => {
    await db.exec(`update events set field_provenance='{"source":"operator"}'`);
    await accept();
    await db.exec(`update events set field_provenance='{"source":"operator","images":null}'`);
    expect((await accepted()).rows[0].result).toBe(true);
    await db.exec('update events set field_provenance=null');
    expect((await accepted()).rows[0].result).toBe(false);
  });
  it('allows fresh acceptance after source changes', async () => {
    await accept();
    await db.exec("update events set address='Changed'");
    await accept();
    await reconcile();
    expect((await cases()).rows).toEqual([]);
  });
  it.each([
    "payload_hash='changed'",
    "source_slug='changed'",
    "source_entity_id='changed'",
    'is_primary=false',
  ])('reopens after changed primary source evidence: %s', async (change) => {
    await db.query("insert into event_sources values($1,'operator','item','original',true,now())", [
      eventId,
    ]);
    await accept();
    await db.exec(`update event_sources set ${change}`);
    expect((await accepted()).rows[0].result).toBe(false);
    await reconcile();
    expect((await cases()).rows[0].status).toBe('pending');
  });
  it('invalidates after adding or deleting primary source evidence', async () => {
    await accept();
    await db.query("insert into event_sources values($1,'operator','item','original',true,now())", [
      eventId,
    ]);
    expect((await accepted()).rows[0].result).toBe(false);
    await accept();
    await db.exec('delete from event_sources');
    expect((await accepted()).rows[0].result).toBe(false);
  });
  it('keeps decisions through source refresh timestamps and secondary source changes', async () => {
    await db.query("insert into event_sources values($1,'operator','item','original',true,now())", [
      eventId,
    ]);
    await accept();
    await db.exec('update event_sources set updated_at=now()');
    await db.query("insert into event_sources values($1,'secondary','item','other',false,now())", [
      eventId,
    ]);
    await db.exec("update event_sources set payload_hash='secondary-change' where not is_primary");
    expect((await accepted()).rows[0].result).toBe(true);
  });
  it('reapplies safely without duplicating branches or triggers', async () => {
    await db.exec(migration);
    await accept();
    await pending();
    expect((await reconcile()).rows[0].result.resolved).toBe(1);
    expect(
      (
        await db.query(
          "select tgname from pg_trigger where tgname='invalidate_changed_event_location_review'",
        )
      ).rows,
    ).toHaveLength(1);
  });
});
