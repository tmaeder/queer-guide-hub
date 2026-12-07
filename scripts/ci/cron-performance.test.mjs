import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { latestFunctionDefinition, withIsolatedPostgres } from './isolated-postgres.mjs';

test('cron query optimizations preserve dates, description/image clusters and facet mapping', () => withIsolatedPostgres((sql) => {
  sql(`create schema api_private;
    create table events(id uuid primary key,start_date timestamptz,schedule jsonb,duplicate_of_id uuid,description text,images text[]);
    create table event_dates(event_id uuid,source_hash text);
    create table rebuilt(id uuid);
    create function event_dates_rebuild_one(uuid) returns integer language plpgsql as $$begin insert into public.rebuilt values($1);return 1;end$$;
    create table event_quality_description_clusters(fingerprint text,event_count int,sample text,refreshed_at timestamptz);
    create table event_quality_image_clusters(image_url text,event_count int,refreshed_at timestamptz);
    create table unified_tag_assignments(tag_id uuid,entity_type text);
    create table venues(id uuid);create table news_articles(id uuid);create table marketplace_listings(id uuid);create table personalities(id uuid);
    create table search_visibility_scores(entity_type text,entity_id uuid,score numeric,breakdown jsonb,suggestions text[],computed_at timestamptz,primary key(entity_type,entity_id));
    create function compute_visibility_score(text,uuid)returns jsonb language sql as $$select '{"score":0.5,"breakdown":{},"suggestions":[]}'::jsonb$$;
    create table admin_automations(id uuid default md5(random()::text)::uuid,slug text primary key,action jsonb,schedule text,enabled boolean,lifecycle_state text,
      consecutive_failures int default 3,consecutive_partials int default 0,last_run_status text,last_run_at timestamptz,auto_pause_threshold int default 3);
    create table admin_automation_runs(id bigserial primary key,automation_id uuid,automation_slug text,started_at timestamptz,status text,items_examined int,items_changed int,finished_at timestamptz,summary jsonb,error text);
    create schema cron;
    create table cron.job(jobid bigserial,jobname text unique,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text)returns bigint language sql as $$insert into cron.job(jobname,schedule,command)values($1,$2,$3)on conflict(jobname)do update set schedule=$2,command=$3 returning jobid$$;
    create table admin_automation_tracked_callers(fn_name text);

  `);
  sql(latestFunctionDefinition('public.admin_automation_effective_command'));
  for (const name of ['event_schedule_hash','event_quality_description_fingerprint','tag_facet_of']) sql(latestFunctionDefinition('public.'+name));
  const migration = readFileSync('supabase/migrations/'+readdirSync('supabase/migrations').find(f=>f.endsWith('_cron_performance_and_registry_repairs.sql')),'utf8');
  sql(migration.slice(0,migration.indexOf('CREATE OR REPLACE FUNCTION api_private.tag_ontology_health')));
  sql(`insert into events select md5(n::text)::uuid,now()+n*interval '1 day',case when n=7 then null else jsonb_build_object('day',n)end,
    case when n=6 then md5('1')::uuid end,
    case when n in(1,2,6)then '<p>Shared festival programme description</p>' when n=3 then 'short' when n=4 then null else E'Long description with\\n whitespace and \\\\symbols' end,
    case when n in(1,2,6)then array['same','same',' ',''] else array['unique-'||n]end
    from generate_series(1,7)n;
    insert into event_dates select id,case when schedule->>'day'='2'then null when schedule->>'day'='3'then 'wrong' else event_schedule_hash(schedule)end from events where schedule->>'day'<>'1';
    create table expected_dates as select e.id from events e where e.schedule is not null and e.duplicate_of_id is null and
      (not exists(select 1 from event_dates d where d.event_id=e.id)or exists(select 1 from event_dates d where d.event_id=e.id and d.source_hash is distinct from event_schedule_hash(e.schedule)))order by e.start_date limit 200;
    create table expected_clusters as select event_quality_description_fingerprint(description)fingerprint,count(*)::int event_count,
      left(min(regexp_replace(btrim(description),'\\s+',' ','g')),240)sample from events where duplicate_of_id is null and event_quality_description_fingerprint(description)is not null
      group by event_quality_description_fingerprint(description)having count(*)>1;
    create table expected_images as select u.url image_url,count(distinct e.id)::int event_count from events e cross join lateral unnest(coalesce(e.images,'{}'::text[]))u(url)
      where duplicate_of_id is null and nullif(btrim(u.url),'')is not null group by u.url having count(distinct e.id)>1;
  `);
  assert.equal(JSON.parse(sql('select run_event_dates_rebuild()')).events_rebuilt,3);
  assert.equal(sql('select count(*)from((select id from expected_dates except select id from rebuilt)union all(select id from rebuilt except select id from expected_dates))d'),'0');
  assert.equal(sql('select count(*)from event_dates d join events e on e.id=d.event_id where e.duplicate_of_id is not null or e.schedule is null'),'0');
  sql('select run_event_quality_cluster_refresh()');
  for (const kind of ['description','image']) {
    const columns=kind==='description'?'fingerprint,event_count,sample':'image_url,event_count';
    const expected=kind==='description'?'expected_clusters':'expected_images';
    assert.equal(sql(`select count(*)from((select ${columns} from ${expected} except select ${columns} from event_quality_${kind}_clusters)union all(select ${columns} from event_quality_${kind}_clusters except select ${columns} from ${expected}))d`),'0');
  }
  sql(`insert into unified_tag_assignments select md5(n::text)::uuid,t from generate_series(1,3)n cross join unnest(array['event','events','VENUES','venue','news_article','tag','unknown',null])t;
    insert into unified_tag_assignments select * from unified_tag_assignments;
    create table expected_facets as select distinct tag_id as concept_id,tag_facet_of(entity_type)facet from unified_tag_assignments where tag_facet_of(entity_type)is not null;`);
  assert.equal(sql('select count(*)from((select *from expected_facets except select *from tag_facets)union all(select *from tag_facets except select *from expected_facets))d'),'0');
  sql(`create table unified_tags(id uuid,status text,human_reviewed boolean);
    create table tag_usage_summary(id uuid,usage_count int);
    create table tag_aliases(id int);
    create table tag_relations(source_tag_id uuid,target_tag_id uuid,relation_type text);
    create table tag_relationship_exclusions(id int);
    create table tag_relationships(tag1_id uuid,tag2_id uuid,similarity_score numeric);
    insert into unified_tags values(md5('1')::uuid,'active',false),(md5('2')::uuid,'active',true),(md5('3')::uuid,'deprecated',false);
    insert into tag_usage_summary values(md5('1')::uuid,0),(md5('2')::uuid,0);`);
  const health=latestFunctionDefinition('api_private.tag_ontology_health');
  const original=health.replace('api_private.tag_ontology_health','api_private.original_health')
    .replace(/  with usage as materialized[\s\S]*?  select jsonb_build_object/, '  select jsonb_build_object')
    .replaceAll('from usage s','from public.tag_usage_summary s').replaceAll('join usage s','join public.tag_usage_summary s').replaceAll('from facets','from public.tag_facets');
  sql(original);
  sql(`insert into admin_automations(slug,enabled,lifecycle_state)values
    ('event_quality_scan',false,'auto_paused'),('event_dates_rebuild',false,'auto_paused'),('event_quality_cluster_refresh',false,'auto_paused'),
    ('tag_ontology_recompute',false,'auto_paused'),('visibility_score_batch',false,'auto_paused'),
    ('marketplace_quality_snapshot',false,'auto_paused'),('unrelated',false,'paused');`);
  sql(migration);
  sql(readFileSync('supabase/migrations/'+readdirSync('supabase/migrations').find(f=>f.endsWith('_restore_tag_facets_invoker.sql')),'utf8'));
  assert.equal(sql("select reloptions @> array['security_invoker=true'] from pg_class where oid='public.tag_facets'::regclass"),'t');
  assert.equal(sql('select count(*)from cron.job where active'),'6');
  assert.equal(sql("select bool_and(enabled and consecutive_failures=0 and auto_pause_threshold=3 and action->>'type'='cron')from admin_automations where slug<>'unrelated'"),'t');
  assert.equal(sql("select not enabled and consecutive_failures=3 from admin_automations where slug='unrelated'"),'t');
  sql('insert into venues select md5(n::text)::uuid from generate_series(1,501)n');
  assert.equal(JSON.parse(sql('select run_visibility_score_batch(5000)')).scored,500);
  assert.equal(JSON.parse(sql('select run_visibility_score_batch(500)')).scored,8);
  assert.equal(sql("select count(*)from search_visibility_scores"),'508');
  assert.equal(sql("select (api_private.tag_ontology_health()-'generated_at')=(api_private.original_health()-'generated_at')"),'t');
  sql(migration);
  sql("update admin_automations set enabled=false,lifecycle_state='paused' where slug='event_dates_rebuild'");
  sql(migration);
  assert.equal(sql("select not enabled and lifecycle_state='paused' from admin_automations where slug='event_dates_rebuild'"),'t');
}));

test('facet maintenance refreshes concurrently, restores resource settings and respects another owner', () => withIsolatedPostgres((sql) => {
  sql(`create extension dblink;create schema api_private;
    create table facet_source(id int primary key,category text);
    insert into facet_source select n,'category-'||n from generate_series(1,100)n;
    create materialized view api_private.marketplace_facet_base as select *from facet_source;
    create unique index facet_id on api_private.marketplace_facet_base(id);
    insert into facet_source values(101,'new category');`);
  sql(latestFunctionDefinition('public.run_marketplace_facet_base_refresh'));
  sql(`do $$declare before text:=current_setting('work_mem');r jsonb;begin
    r:=public.run_marketplace_facet_base_refresh();
    if r->>'rows'<>'101' then raise exception 'refresh did not publish source changes';end if;
    if current_setting('work_mem')<>before then raise exception 'resource setting leaked to caller';end if;
  end$$;`);
  sql("insert into facet_source values(102,'next category')");
  const result=sql(`set statement_timeout='500ms';
    select dblink_connect('owner','host='||current_setting('unix_socket_directories')||' dbname=postgres');
    select dblink_exec('owner','begin');
    select dblink_exec('owner',$remote$do $lock$begin perform pg_advisory_xact_lock(hashtext('marketplace_facet_base_refresh'));end$lock$;$remote$);
    select public.run_marketplace_facet_base_refresh();select dblink_exec('owner','rollback');`);
  assert.match(result,/already_running/);
  assert.equal(sql('select count(*)from api_private.marketplace_facet_base'),'101');
  assert.equal(JSON.parse(sql('select public.run_marketplace_facet_base_refresh()')).rows,102);
}));
