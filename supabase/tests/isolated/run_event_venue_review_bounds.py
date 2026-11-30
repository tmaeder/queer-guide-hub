#!/usr/bin/env python3
"""Bound detector calls, rotate unresolved issues, and preserve manual decisions."""
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = next((ROOT / 'supabase/migrations').glob('*_automation_backlog_blockers.sql'))
schema = r"""
create schema api_private;
create table admin_automations(id uuid default gen_random_uuid(),slug text primary key,action jsonb default '{}',enabled boolean default false,last_run_at timestamptz,last_run_status text,
 lifecycle_state text default 'auto_paused',consecutive_failures int default 3,consecutive_partials int default 0,updated_at timestamptz);
insert into admin_automations(slug,action) values('event_venue_link','{"type":"cron","command":"preserve original job"}');
insert into admin_automations(slug,action) select slug,jsonb_build_object('type','cron','command','body {"batch_size":'||n||'}')
 from(values('event_image_backfill',12),('event_image_quality',25),('marketplace_link_checker',75),('marketplace_description_enhance',50))v(slug,n);
create table event_quality_issues(id uuid primary key,event_id uuid,detected_at timestamptz,status text default 'open',issue_code text default 'NAMED_VENUE_UNLINKED',
 evidence jsonb default '{}',reviewed_by uuid,reviewed_at timestamptz,resolved_at timestamptz,resolution text);
create table event_quality_current(event_id uuid primary key,open_issue_codes text[]);
create table detector_calls(event_id uuid);
create table current_findings(event_id uuid primary key);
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
        sql('begin;\n' + MIGRATION.read_text() + '\ncommit;')
        assert value("select jsonb_agg((regexp_match(action->>'command','batch_size\":([0-9]+)'))[1]::int order by slug) from admin_automations where enabled") == [4, 5, 3, 10]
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
        sql('begin;\n' + MIGRATION.read_text() + '\ncommit;')
        assert sql("select enabled from admin_automations where slug='marketplace_link_checker'") == 'f'
        assert sql("select action->>'command' from admin_automations where slug='event_venue_link'") == 'preserve original job'
        print('PASS: bounded detector calls, late-item recovery, wraparound, dry-run/zero limits, manual holds, invalid cursor, real runner budget/metrics and manual pause preservation')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', tmp + '/data', '-m', 'immediate', '-w', 'stop'], stdout=subprocess.DEVNULL)
