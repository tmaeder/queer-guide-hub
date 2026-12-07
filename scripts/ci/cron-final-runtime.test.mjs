import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { latestFunctionDefinition,withIsolatedPostgres } from './isolated-postgres.mjs';

test('queue reconciliation passes held/live prefixes, wraps cursors and preserves active generations',()=>withIsolatedPostgres(sql=>{
  sql(`create schema api_private;
    create table admin_automations(slug text,enabled boolean);
    create table api_private.ingestion_domain_controls(domain text primary key,target_table text,parent_slug text,validation_ids uuid[],reconcile_after_created_at timestamptz,reconcile_after_id uuid,reconcile_cleanup_after_id uuid);
    create table ingestion_staging(id uuid primary key,target_table text,disposition text,created_at timestamptz not null,pipeline_run_id uuid,ready boolean);
    create table api_private.ingestion_domain_queue(staging_id uuid primary key,domain text,enqueued_at timestamptz,generation int default 1,processed_generation int default 0,stage_cursor int default 0,lease_expires_at timestamptz,last_error text);
    create table api_private.ingestion_finalization_receipts(lease_token uuid,finished_at timestamptz);
    create function api_private.ingestion_domain_row_ready(ingestion_staging)returns boolean language sql as $$select $1.ready$$;
    create function api_private.ingestion_run_is_live(uuid)returns boolean language sql as $$select coalesce($1=md5('live')::uuid,false)$$;
    create function dispatch_ingestion_domain_queue()returns void language sql as $$select$$;
    insert into admin_automations values('parent',true),('paused',false);
    insert into api_private.ingestion_domain_controls(domain,target_table,parent_slug)values('event','events','parent'),('venue','venues','paused');
    insert into ingestion_staging select md5(n::text)::uuid,'events','pending',now()+n*interval '1 second',case when n=5 then md5('live')::uuid end,n>=5 from generate_series(1,8)n;
    insert into ingestion_staging values(md5('paused')::uuid,'venues','pending',now(),null,true);`);
  sql(latestFunctionDefinition('public.reconcile_ingestion_domain_queue'));
  for(let i=0;i<5;i++)sql('select reconcile_ingestion_domain_queue(2)');
  assert.equal(sql('select count(*)from api_private.ingestion_domain_queue'),'3');
  assert.equal(sql("select count(*)from api_private.ingestion_domain_queue where staging_id in(md5('5')::uuid,md5('paused')::uuid)"),'0');
  sql("update ingestion_staging set ready=true where id=md5('1')::uuid");
  for(let i=0;i<5;i++)sql('select reconcile_ingestion_domain_queue(2)');
  assert.equal(sql("select count(*)from api_private.ingestion_domain_queue where staging_id=md5('1')::uuid"),'1');
  sql(`update ingestion_staging set ready=false;
    update api_private.ingestion_domain_queue set lease_expires_at=now()+interval '1 hour' where staging_id=md5('6')::uuid;
    update api_private.ingestion_domain_queue set last_error='retain' where staging_id=md5('7')::uuid;
    update api_private.ingestion_domain_queue set stage_cursor=1 where staging_id=md5('8')::uuid;`);
  for(let i=0;i<6;i++)sql('select reconcile_ingestion_domain_queue(2)');
  assert.equal(sql("select processed_generation from api_private.ingestion_domain_queue where staging_id=md5('1')::uuid"),'1');
  assert.equal(sql("select bool_and(processed_generation=0)from api_private.ingestion_domain_queue where staging_id<>md5('1')::uuid"),'t');
}));

test('single detector capture preserves scoring, issue evidence and accepted description reviews',()=>withIsolatedPostgres(sql=>{
  sql(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
    create function auth.uid()returns uuid language sql as $$select null::uuid$$;
    create function assert_admin_or_internal()returns void language sql as $$select$$;
    create table events(id uuid primary key,duplicate_of_id uuid,title text,description text,city_id uuid,country_id uuid,data_source text,website text,ticket_url text,images text[],logo_url text,event_type text,external_id text,field_provenance jsonb,liveness_status text,last_verified_at timestamptz,status text,start_date timestamptz,end_date timestamptz,updated_at timestamptz,quality_score int);
    create table event_sources(event_id uuid,source_url text);
    create table event_quality_rollout(singleton boolean,rubric_version int);insert into event_quality_rollout values(true,7);
    create table event_quality_issues(id bigserial,event_id uuid,status text default 'open',detector text default 'event-quality-scan',dimension text,issue_code text,severity text,evidence jsonb,evidence_hash text,detected_at timestamptz,last_seen_at timestamptz,resolved_at timestamptz,reviewed_at timestamptz,resolution text);
    create unique index issue_open on event_quality_issues(event_id,issue_code)where status='open';
    create table event_quality_current(event_id uuid primary key,rubric_version int,event_scope text,completeness_score int,validity_score int,linkage_score int,provenance_score int,media_score int,freshness_score int,overall_score int,quality_tier text,issue_codes text[],open_issue_codes text[],blocker_codes text[],assessed_at timestamptz,input_updated_at timestamptz,details jsonb);
    create table event_quality_description_clusters(refreshed_at timestamptz);create table event_quality_image_clusters(refreshed_at timestamptz);
    create table dedup_review_queue(entity_type text,status text,keep_id uuid,drop_id uuid,created_at timestamptz);
    create table fixture_findings(event_id uuid,dimension text,issue_code text,severity text,evidence jsonb);
    create sequence detector_calls;
    create function event_quality_findings(uuid)returns table(dimension text,issue_code text,severity text,evidence jsonb)language plpgsql as $$begin perform nextval('detector_calls');return query select f.dimension,f.issue_code,f.severity,f.evidence from fixture_findings f where f.event_id=$1;end$$;
    create function api_private.resolve_obsolete_event_image_issues(int,text,boolean)returns int language sql as $$select 0$$;
    create function api_private.historical_graph_artwork_scope(uuid)returns text language sql as $$select null::text$$;
    create function reconcile_historical_graph_artwork(int,boolean,uuid[])returns jsonb language sql as $$select '{}'::jsonb$$;
    insert into events select md5(n::text)::uuid,case when n=6 then md5('duplicate')::uuid end,'Event '||n,repeat('Description ',10),md5('city')::uuid,null,'official','https://example.org',null,array['image'],null,'festival','source-'||n,'{}','verified',now(),'completed',now()+case when n%2=0 then interval '1 day' else interval '-1 day' end,null,now(),50 from generate_series(1,6)n;
    insert into event_sources select id,'https://example.org'from events;
    insert into fixture_findings select md5('2')::uuid,'validity','DATE_TEST','critical','{}';
    insert into fixture_findings select md5('3')::uuid,'linkage','LINK_TEST','high','{}';
    insert into fixture_findings select md5('4')::uuid,'media','MEDIA_TEST','medium','{}';
    insert into fixture_findings select md5('5')::uuid,'completeness','DESCRIPTION_REUSED','medium',jsonb_build_object('fingerprint',md5('description'),'cluster_size',3);
    insert into event_quality_issues(event_id,status,dimension,issue_code,severity,evidence,evidence_hash)values(md5('5')::uuid,'accepted','completeness','DESCRIPTION_REUSED','medium',jsonb_build_object('fingerprint',md5('description'),'cluster_size',2),'older hash');`);
  const old=readFileSync('supabase/migrations/99991790271091_event_data_quality_programme.sql','utf8');
  const start=old.toLowerCase().indexOf('create or replace function public.compute_event_quality(');
  const tail=old.slice(start);const delim=/\bas\s+(\$\w*\$)/i.exec(tail);const end=tail.indexOf(delim[1],delim.index+delim[0].length);
  sql(tail.slice(0,end+delim[1].length).replace('public.compute_event_quality','public.old_compute_event_quality')+';');
  sql('create table expected as select id,old_compute_event_quality(id)quality from events');
  sql(latestFunctionDefinition('api_private.compute_event_quality_from_findings'));
  sql(latestFunctionDefinition('public.compute_event_quality'));
  assert.equal(sql('select bool_and(compute_event_quality(id)is not distinct from quality)from expected'),'t');
  assert.equal(sql("select compute_event_quality(md5('missing')::uuid)is null"),'t');
  sql(latestFunctionDefinition('api_private.run_event_quality_scan'));
  sql('alter sequence detector_calls restart with 1');
  const result=JSON.parse(sql("select api_private.run_event_quality_scan(100,'all',false)"));
  assert.equal(result.assessed,5);
  assert.equal(sql('select last_value from detector_calls'),'5');
  assert.equal(sql("select count(*)from event_quality_issues where issue_code='DESCRIPTION_REUSED'and status='open'"),'0');
  assert.equal(sql("select count(*)from event_quality_issues where status='open'"),'3');
  assert.equal(sql("select bool_and(q.quality_tier=e.quality->>'quality_tier'and q.overall_score=(e.quality->>'overall_score')::int)from event_quality_current q join expected e on e.id=q.event_id"),'t');
}));

test('shared snapshot scans retain every metric with duplicate links, inactive listings and missing assets',()=>withIsolatedPostgres(sql=>{
  sql(`create table marketplace_listings(id uuid,status text,department text,description text,images text[],merchant_id int,link_checked_at timestamptz,last_seen_at timestamptz,attributes_extracted_at timestamptz,content_rating text,subcategory_group text,subcategory text,tagged_at timestamptz,archived_reason text);
    create table image_asset_links(entity_id uuid,entity_type text,asset_id uuid);
    create table image_assets(id uuid,width int,height int,optimization_status text,alt_text text);
    create table marketplace_listing_sources(listing_id uuid);
    create table marketplace_listing_variants(listing_id uuid);
    create table marketplace_price_history(price_usd numeric);
    create table admin_automations(slug text,enabled boolean,consecutive_failures int);
    create table admin_automation_runs(automation_slug text,items_changed int,items_examined int,started_at timestamptz,finished_at timestamptz,summary jsonb);
    create table marketplace_brands(status text);create table guide_picks(entity_type text,is_orphaned boolean);create table marketplace_enhance_queue(id int);
    insert into marketplace_listings select md5(n::text)::uuid,case when n=9 then 'inactive'else 'active'end,'other',case when n<7 then ' Same boiler 'when n=7 then ' 'else null end,'{}',null,null,null,null,'sfw','dildos',null,null,null from generate_series(1,9)n;
    insert into image_assets values(md5('asset1')::uuid,500,500,'failed',''),(md5('asset2')::uuid,900,900,'optimized','Described'),(md5('asset3')::uuid,null,null,'pending',null);
    insert into image_asset_links values(md5('1')::uuid,'marketplace_listing',md5('asset1')::uuid),(md5('1')::uuid,'marketplace_listing',md5('asset2')::uuid),(md5('2')::uuid,'marketplace_listing',md5('asset1')::uuid),(md5('9')::uuid,'marketplace_listing',md5('asset3')::uuid),(md5('3')::uuid,'event',md5('asset3')::uuid),(md5('4')::uuid,'marketplace_listing',md5('missing asset')::uuid);
    insert into marketplace_listing_sources values(md5('1')::uuid);
    insert into marketplace_listing_variants values(md5('1')::uuid),(md5('1')::uuid);
    insert into admin_automations values('marketplace_variant_backfill',true,0);
    insert into admin_automation_runs select 'marketplace_variant_backfill',0,10,now()-n*interval '1 hour',now()-n*interval '1 hour','{}'from generate_series(1,3)n;`);
  const aggregate=definition=>definition.slice(definition.indexOf('  WITH '),definition.indexOf('  INSERT INTO public.marketplace_quality_snapshots')).replace(/\) INTO v_stats FROM l;[\s\S]*/,') FROM l;');
  const old=latestFunctionDefinition('public.run_marketplace_quality_snapshot','99991796599612');
  const current=latestFunctionDefinition('public.run_marketplace_quality_snapshot');
  const expected=JSON.parse(sql(aggregate(old)));
  const actual=JSON.parse(sql(aggregate(current)));
  assert.deepEqual(actual,expected);
  assert.equal(actual.active_total,8);
  assert.equal(actual.image_opt_failed,2);
  assert.equal(actual.image_dimensions_missing,1);
  assert.equal(actual.image_opt_missing,7);
  assert.equal(actual.boilerplate_groups,1);
}));

test('cluster refresh leaves previous snapshot readable until atomic replacement commits',()=>withIsolatedPostgres(sql=>{
  sql(`create extension dblink;
    create table events(id uuid,description text,images text[],duplicate_of_id uuid);
    create table event_quality_description_clusters(fingerprint text,event_count int,sample text,refreshed_at timestamptz);
    create table event_quality_image_clusters(image_url text,event_count int,refreshed_at timestamptz);
    create schema api_private;
    create table api_private.event_quality_cluster_rescan(event_id uuid primary key,queued_at timestamptz not null default now());
    insert into events select md5(n::text)::uuid,'A shared official programme description',array['new-image'],null from generate_series(1,3)n;
    insert into event_quality_description_clusters values('previous',2,'Previous complete snapshot',now());
    insert into event_quality_image_clusters values('previous-image',2,now());`);
  sql(latestFunctionDefinition('public.event_quality_description_fingerprint'));
  sql(latestFunctionDefinition('public.run_event_quality_cluster_refresh'));
  sql(`set statement_timeout='500ms';
    select dblink_connect('writer','host='||current_setting('unix_socket_directories')||' dbname=postgres');
    select dblink_exec('writer','begin');
    select dblink_exec('writer',$remote$do $work$begin perform public.run_event_quality_cluster_refresh();end$work$;$remote$);
    do $read$begin
     if not exists(select 1 from event_quality_description_clusters where fingerprint='previous')
      or not exists(select 1 from event_quality_image_clusters where image_url='previous-image')
     then raise exception 'Previous snapshot unavailable while replacement is uncommitted';end if;
    end$read$;
    select dblink_exec('writer','commit');
    do $read$begin
     if exists(select 1 from event_quality_description_clusters where fingerprint='previous')
      or not exists(select 1 from event_quality_description_clusters where event_count=3)
      or not exists(select 1 from event_quality_image_clusters where image_url='new-image'and event_count=3)
     then raise exception 'Complete replacement did not publish atomically';end if;
    end$read$;`);
}));

test('gate retry rechecks fresh snapshots after schema-cache stalls and still rejects breached or stale results',()=>{
  for(const mode of ['healthy','breached','stale']){
    const bootstrap=`process.env.SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';
      const mode=${JSON.stringify(mode)};let snapshots=0;let live=0;
      const originalTimer=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>originalTimer(fn,ms===30000?0:ms,...args);
      globalThis.fetch=async url=>{
        const path=new URL(url);const release=path.searchParams.get('rpc')==='eq.release_gate_checks';
        if(path.pathname.endsWith('/gate_snapshots')){
          if(release&&++snapshots===1)return new Response('{"code":"PGRST002"}',{status:503});
          const result=[{gate:'fixture_gate',severity:'critical',failures:mode==='breached'?1:0,detail:{}}];
          return Response.json([{result,computed_at:new Date(Date.now()-(mode==='stale'?3600000:0)).toISOString(),last_error:null}]);
        }
        live++;return new Response('{"code":"57014"}',{status:500});
      };
      process.on('exit',()=>{console.log('fixture calls',JSON.stringify({snapshots,live}));});
      await import('./scripts/check-data-quality-gates.mjs');`;
    const result=spawnSync(process.execPath,['--input-type=module','-e',bootstrap],{encoding:'utf8'});
    assert.equal(result.status,mode==='healthy'?0:1,result.stderr);
    assert.match(result.stdout,/"snapshots":2/);
    assert.match(result.stdout,mode==='stale'?/"live":2/:/"live":1/);
    if(mode==='breached')assert.match(result.stderr,/fixture_gate: 1 > ceiling 0/);
  }
});
