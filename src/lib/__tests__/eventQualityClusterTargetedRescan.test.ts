import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    process.cwd(),
    'supabase/migrations/99991796663834_event_quality_cluster_targeted_rescan.sql',
  ),
  'utf8',
);

// A minimal scan carrying the two anchors the migration patches, in the
// whitespace pg_get_functiondef produces for the live function.
const scan = `
create function api_private.run_event_quality_scan(p_batch integer default 500, p_scope text default 'all', p_dry_run boolean default true)
returns jsonb language plpgsql as $f$
declare r record; v_n int := 0;
begin
  for r in select e.* from public.events e left join public.event_quality_current qc on qc.event_id=e.id
    where e.duplicate_of_id is null and (qc.event_id is null
        or qc.assessed_at<greatest(
          coalesce((select max(refreshed_at) from public.event_quality_description_clusters),'epoch'::timestamptz),
          coalesce((select max(refreshed_at) from public.event_quality_image_clusters),'epoch'::timestamptz)))
    limit p_batch
  loop
    v_n := v_n + 1;
    if p_dry_run then continue; end if;
    insert into public.event_quality_current(event_id,assessed_at,input_updated_at,details)
    values(r.id,now(),r.updated_at,'{}')
    on conflict(event_id) do update set assessed_at=excluded.assessed_at,
      input_updated_at=excluded.input_updated_at,details=excluded.details;

  end loop;
  return jsonb_build_object('assessed', v_n);
end $f$;`;

let db: PGlite;
const one = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];
const queued = async () =>
  Number(
    (
      await one<{ n: number }>(
        'select count(*)::int n from api_private.event_quality_cluster_rescan',
      )
    ).n,
  );
const scanned = async (dry = false) =>
  Number(
    (
      await one<{ r: { assessed: number } }>(
        `select api_private.run_event_quality_scan(100,'all',${dry}) r`,
      )
    ).r.assessed,
  );
const refresh = async () =>
  (
    await one<{ r: { events_queued: number } }>(
      'select public.run_event_quality_cluster_refresh() r',
    )
  ).r.events_queued;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create schema api_private;
    create role anon; create role authenticated;
    create table public.events(id uuid primary key default gen_random_uuid(), description text,
      images text[], duplicate_of_id uuid, updated_at timestamptz default now());
    create table public.event_quality_description_clusters(fingerprint text, event_count int, sample text, refreshed_at timestamptz);
    create table public.event_quality_image_clusters(image_url text, event_count int, refreshed_at timestamptz);
    create table public.event_quality_current(event_id uuid primary key, assessed_at timestamptz,
      input_updated_at timestamptz, details jsonb);
    create function public.event_quality_description_fingerprint(p text) returns text language sql immutable as
      $$ select case when length(v)>=20 then md5(v) end from (select lower(regexp_replace(
        btrim(regexp_replace(coalesce(p,''),'<[^>]*>',' ','g')),'\\s+',' ','g')) v) s $$;
    create table public.admin_automation_runs(id bigserial, automation_id uuid, automation_slug text,
      started_at timestamptz, finished_at timestamptz, status text, summary jsonb);
    create table public.community_submissions(id uuid primary key default gen_random_uuid(), content_type text,
      fingerprint text, feedback_status text, resolution text, resolved_at timestamptz, data jsonb);
    create table public.feedback_stories(id uuid primary key default gen_random_uuid(), labels text[], status text, resolved_at timestamptz);
    create table public.feedback_story_members(story_id uuid, submission_id uuid);
    create function public.report_automation_failure(public.admin_automation_runs) returns void language sql as $$ select $$;
    ${scan}
    insert into public.events(description, images)
    select case when g % 3 = 0 then 'the same long description shared by events'
                else 'a unique description for event ' || g end,
           array['https://img/' || (g % 5)]
    from generate_series(1, 30) g;
  `);
  await db.exec(migration);
  await refresh();
  while ((await scanned()) > 0);
});
afterAll(() => db.close());

describe('event quality cluster refresh queues only changed events', () => {
  it('reads the queue instead of the global cluster timestamp', async () => {
    const src = (
      await one<{ s: string }>(
        "select prosrc s from pg_proc where proname='run_event_quality_scan'",
      )
    ).s;
    expect(src).toContain('api_private.event_quality_cluster_rescan cr where cr.event_id=e.id');
    expect(src).not.toContain('max(refreshed_at)');
  });

  it('an unchanged refresh makes no event eligible', async () => {
    expect(await refresh()).toBe(0);
    expect(await scanned(true)).toBe(0);
  });

  it('a changed cluster queues exactly its members, and the scan drains them', async () => {
    await db.exec(`update public.events set description='the same long description shared by events'
      where id=(select id from public.events where description like 'a unique%' order by id limit 1)`);
    // 10 existing members plus the event that joined.
    expect(await refresh()).toBe(11);
    expect(await scanned(true)).toBe(11);
    expect(await queued()).toBe(11); // a dry run leaves the queue
    expect(await scanned()).toBe(11);
    expect(await queued()).toBe(0);
  });
});
