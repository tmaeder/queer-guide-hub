#!/usr/bin/env python3
"""Bound detector calls, rotate unresolved issues, and preserve manual decisions."""
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = next((ROOT / 'supabase/migrations').glob('*_automation_backlog_blockers.sql'))
# Queue ordering runs against the complete actual queue schema in its own suite.
migration = re.sub(r'DO \$claim_order\$[\s\S]*?\$claim_order\$;', '', MIGRATION.read_text())
schema = r"""
create schema api_private;create schema cron;create schema extensions;
create extension pg_trgm with schema extensions;
create table admin_automations(id uuid default gen_random_uuid(),slug text primary key,action jsonb default '{}',enabled boolean default false,last_run_at timestamptz,last_run_status text,
 lifecycle_state text default 'auto_paused',consecutive_failures int default 3,consecutive_partials int default 0,updated_at timestamptz,schedule text default '0 * * * *');
insert into admin_automations(slug,action) values('event_venue_link','{"type":"cron","command":"preserve original job"}');
insert into admin_automations(slug,action) select slug,jsonb_build_object('type','cron','command','body {"batch_size":'||n||'}')
 from(values('event_image_backfill',12),('event_image_quality',25),('marketplace_link_checker',75),('marketplace_description_enhance',50))v(slug,n);
create table cron.job(jobid bigserial primary key,jobname text unique,schedule text,command text,active boolean default true);
create function cron.schedule(p_name text,p_schedule text,p_command text) returns bigint language sql as $$
 insert into cron.job(jobname,schedule,command) values(p_name,p_schedule,p_command)
 on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command returning jobid$$;
create function admin_automation_effective_command(text,p_command text) returns text language sql as $$select p_command$$;
insert into admin_automations(slug,enabled,lifecycle_state,action)values('news_fill_rss',true,'active','{"type":"cron","jobname":"news-fill-rss","command":"/source-rss-news {\"max_feeds_per_run\":15,\"maxArticles\":100}"}');
insert into cron.job(jobname,command)values('news_fill_rss','/source-rss-news');
create table event_quality_issues(id uuid primary key,event_id uuid,detected_at timestamptz,status text default 'open',issue_code text default 'NAMED_VENUE_UNLINKED',
 evidence jsonb default '{}',reviewed_by uuid,reviewed_at timestamptz,resolved_at timestamptz,resolution text);
create table event_quality_current(event_id uuid primary key,open_issue_codes text[]);
create table detector_calls(event_id uuid);
create table current_findings(event_id uuid primary key);
create table events(id uuid primary key,is_public boolean default true,duplicate_of_id uuid,start_date timestamptz default now()+interval '1 day',venue_id uuid,venue_name text default 'Source venue',field_provenance jsonb default '{}',data_source text default 'publisher',external_id text default '',address text,city_id uuid,country_id uuid,latitude numeric,longitude numeric,status text default 'active');
create table venues(id uuid primary key,city_id uuid,country_id uuid,name text,name_normalized text,latitude numeric,longitude numeric,duplicate_of_id uuid,closed_at timestamptz);
create table cities(id uuid primary key,name text,duplicate_of_id uuid);
create table queer_villages(name text);
create function normalize_name(text) returns text language sql immutable as $$select lower(btrim($1))$$;
create table review_queue(id uuid default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,status text,details jsonb default '{}',resolved_by uuid,resolved_at timestamptz);
create unique index review_pending on review_queue(entity_type,entity_id,review_type) where status='pending';
create table source_calls(event_id uuid);
create function api_private.event_source_lists_multiple_venues(p uuid,p_source text,text,text,text) returns boolean language plpgsql as $$begin insert into source_calls values(p);return p_source='exempt';end$$;
create function api_private.event_has_verified_nonfixed_location(uuid,jsonb) returns boolean language sql as $$select false$$;
create function api_private.event_source_confirms_park_location(uuid,text,text,text,text) returns boolean language sql as $$select false$$;
create function api_private.event_source_confirms_ticketmaster_location(uuid,text,text,text,text) returns boolean language sql as $$select false$$;
create table admin_automation_runs(id bigserial primary key,automation_id uuid,automation_slug text,started_at timestamptz,finished_at timestamptz,status text,items_examined int,items_changed int,summary jsonb,error text);
create function reconcile_agendaq_event_venues(int,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
create function api_private.reconcile_source_referenced_event_venues(int,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
create function api_private.reconcile_agendaq_location_labels(int,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
create function link_event_venues(int,boolean,boolean) returns jsonb language sql as $$select '{"candidates":0,"linked":0}'::jsonb$$;
create function assert_admin_or_internal() returns void language plpgsql as $$begin end$$;
create function event_quality_findings(p uuid) returns table(issue_code text) language plpgsql as $$begin
 insert into detector_calls values(p);
 return query select 'NAMED_VENUE_UNLINKED'::text from current_findings where event_id=p;
end$$;
insert into event_quality_issues(id,event_id,detected_at)
 select md5(n::text)::uuid,md5(n::text)::uuid,'2026-01-01'::timestamptz+n*interval '1 second' from generate_series(1,1000)n;
insert into current_findings select event_id from event_quality_issues where event_id<>md5('850')::uuid;
insert into event_quality_current select event_id,array['NAMED_VENUE_UNLINKED'] from event_quality_issues;
update event_quality_issues set reviewed_by=md5('human')::uuid where id=md5('2')::uuid;
update event_quality_issues set evidence='{"manual_hold":true}' where id=md5('3')::uuid;
update event_quality_issues set reviewed_at=now() where id=md5('4')::uuid;
update event_quality_issues set evidence='{"hard_blocker":true}' where id=md5('5')::uuid;
delete from current_findings where event_id in(select md5(n::text)::uuid from generate_series(2,5)n);
"""
with tempfile.TemporaryDirectory(prefix='qg-venue-review-') as tmp:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    subprocess.run([str(PG / 'initdb'), '-D', tmp + '/data', '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', tmp + '/data', '-l', tmp + '/postgres.log', '-o', f'-k {tmp} -p {port} -h ""', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    cmd = [str(PG / 'psql'), '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', tmp, '-p', str(port), 'postgres']

    def sql(query):
        result = subprocess.run(cmd, input=query, text=True, capture_output=True)
        if result.returncode:
            raise AssertionError(result.stderr)
        return result.stdout.strip()

    def value(query):
        return json.loads(sql(query).splitlines()[-1])

    try:
        sql(schema)
        sql('begin;\n' + migration + '\ncommit;')
        assert value("select jsonb_agg((regexp_match(action->>'command','batch_size\":([0-9]+)'))[1]::int order by slug) from admin_automations where enabled and slug<>'news_fill_rss'") == [4, 5, 3, 10]
        assert sql('select count(*) from cron.job') == '5'
        assert sql("select action->>'jobname' from admin_automations where slug='news_fill_rss'") == 'news_fill_rss'
        assert sql("select command like '%\"max_feeds_per_run\":3%' and command like '%\"maxArticles\":20%' from cron.job where jobname='news_fill_rss'") == 't'
        assert sql("select count(*) from cron.job where jobname='news-fill-rss'") == '0'
        assert sql("select enabled from admin_automations where slug='event_venue_link'") == 'f'
        result = value('select reconcile_event_venue_quality_reviews(1,true)')
        assert result == {'dry_run': True, 'examined': 1, 'resolved_venue_findings': 0}, result
        assert sql('select count(*) from detector_calls') == '1'
        assert sql("select action ? 'venue_review_cursor' from admin_automations where slug='event_venue_link'") == 'f'
        sql('truncate detector_calls')
        assert value('select reconcile_event_venue_quality_reviews(0,false)')['examined'] == 0
        assert sql('select count(*) from detector_calls') == '0'
        for _ in range(10):
            result = value('select reconcile_event_venue_quality_reviews(2000,false)')
            assert result['examined'] <= 100
        assert sql("select status from event_quality_issues where id=md5('850')::uuid") == 'resolved'
        assert sql("select cardinality(open_issue_codes) from event_quality_current where event_id=md5('850')::uuid") == '0'
        assert sql("select count(*) from event_quality_issues where id in(select md5(n::text)::uuid from generate_series(2,5)n) and status='open'") == '4'
        sql('truncate detector_calls')
        wrapped = value('select reconcile_event_venue_quality_reviews(1,false)')
        assert wrapped['examined'] == 1
        assert sql("select event_id=md5('1')::uuid from detector_calls") == 't'
        sql("update admin_automations set action=action||'{\"venue_review_cursor\":{\"detected_at\":\"invalid\",\"issue_id\":\"invalid\"}}' where slug='event_venue_link'")
        assert value('select reconcile_event_venue_quality_reviews(1,false)')['examined'] == 1
        sql("update admin_automations set enabled=true where slug='event_venue_link'; truncate detector_calls")
        assert value('select run_event_venue_link()')['examined'] == 25
        assert sql('select count(*) from detector_calls') == '25'
        assert sql('select items_examined from admin_automation_runs order by id desc limit 1') == '25'
        sql("update admin_automations set enabled=false,lifecycle_state='paused' where slug='marketplace_link_checker'")
        sql('begin;\n' + migration + '\ncommit;')
        assert sql("select enabled from admin_automations where slug='marketplace_link_checker'") == 'f'
        assert sql("select action->>'command' from admin_automations where slug='event_venue_link'") == 'preserve original job'
        sql("insert into events(id,data_source) select md5('venue:'||n)::uuid,case when n<=5 then 'exempt' else 'publisher' end from generate_series(1,60)n")
        sql("insert into events(id,venue_id)values(md5('held')::uuid,md5('venue')::uuid),(md5('linked')::uuid,md5('venue')::uuid)")
        sql("insert into review_queue(entity_type,entity_id,review_type,status,details) values('event',md5('held')::uuid,'venue_link_candidate','pending','{\"manual_hold\":true}'),('event',md5('linked')::uuid,'venue_link_candidate','pending','{}')")
        for _ in range(3):
            result = value('select reconcile_event_venue_link_reviews()')
            assert result['examined'] <= 25
        assert result['converged'] and result['unaccounted'] == 0, result
        assert sql('select count(*) from source_calls') == '60'
        assert sql("select count(*) from review_queue where status='pending' and details->>'source'='venue_quality_v2'") == '55'
        assert sql("select status from review_queue where entity_id=md5('held')::uuid") == 'pending'
        assert sql("select status from review_queue where entity_id=md5('linked')::uuid") == 'resolved'
        assert value('select reconcile_event_venue_link_reviews()')['examined'] == 5
        first, second = '00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000012'
        sql(f"insert into events(id,city_id,country_id) values('{first}',md5('city')::uuid,md5('country')::uuid),('{second}',md5('city')::uuid,md5('country')::uuid)")
        sql("insert into venues(id,city_id,country_id,name,name_normalized) select md5('venue:'||n)::uuid,md5('city')::uuid,case when n=3 then md5('other country')::uuid else md5('country')::uuid end,'Source venue','source venue' from generate_series(1,3)n")
        sql('truncate source_calls')
        assert sql("select count(*) from find_event_venue_candidates(1,true)") == '2'
        assert sql('select count(*) from source_calls') == '1'
        assert sql(f"select set_config('app.event_venue_link_event_ids','{{{second}}}',false);select bool_and(event_id='{second}') from find_event_venue_candidates(25,true)").splitlines()[-1] == 't'
        sql('truncate source_calls')
        assert sql("select set_config('app.event_venue_link_event_ids','{}',false);select count(*) from find_event_venue_candidates(25,true)").splitlines()[-1] == '0'
        assert sql('select count(*) from source_calls') == '0'
        sql("select set_config('app.event_venue_link_event_ids','',false)")
        assert value('select run_event_venue_link()')['venue_match_examined'] == 2
        assert sql("select coalesce(current_setting('app.event_venue_link_event_ids',true),'')") == ''
        print('PASS: bounded detector calls, late-item recovery, wraparound, dry-run/zero limits, manual holds/pauses, actual runner metrics, bounded review creation/source exemptions and exact cron registration without RSS alias duplication')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', tmp + '/data', '-m', 'immediate', '-w', 'stop'], stdout=subprocess.DEVNULL)
