#!/usr/bin/env python3
"""Exercise operator RPC authorization and blocked writes in disposable PostgreSQL."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migration, = (ROOT / 'supabase/migrations').glob('*_cruise_owner_editing.sql')
operator_sql = migration.read_text()
quality_sql = (ROOT / 'supabase/migrations/99991790271091_event_data_quality_programme.sql').read_text()
url_validator = re.search(r'create or replace function public\.event_quality_url_is_safe\b[\s\S]+?\$\$;', quality_sql, re.I).group()
save_sql = (ROOT / 'supabase/migrations/99991796915209_admin_save_cruise.sql').read_text()
submission_sql = (ROOT / 'supabase/migrations/99991797104381_cruise_submissions.sql').read_text()
accept_sql = re.search(r'create or replace function public\.accept_cruise_submission\([\s\S]+?\$fn\$;', submission_sql, re.I).group()
OWNER = '00000000-0000-0000-0000-000000000001'
OTHER = '00000000-0000-0000-0000-000000000002'
EVENT = '00000000-0000-0000-0000-000000000003'
ORG = '00000000-0000-0000-0000-000000000004'
OTHER_ORG = '00000000-0000-0000-0000-000000000005'
CLAIM = '00000000-0000-0000-0000-000000000006'
CITY = '00000000-0000-0000-0000-000000000007'
STAMP = '2026-01-01T00:00:00Z'
request = json.dumps({'title': 'Corrected sailing', 'start_date': '2027-02-01',
                     'end_date': '2027-02-10', 'cruise': {'ports': [{'city_id': CITY}],
                     'sailing': {'ship_name': 'Operator ship', 'sailing_type': 'ocean', 'crowd': 'mixed'},
                     'organizer': {'organization_id': OTHER_ORG}}})
schema = f"""
create schema auth; create role anon; create role authenticated; create role service_role;
grant usage on schema auth to authenticated,service_role;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table organizations(id uuid primary key,name text);
create table listing_owner_claims(id uuid primary key,entity_type text,entity_id uuid,status text,user_id uuid);
create table events(id uuid primary key,title text,slug text,start_date timestamptz,end_date timestamptz,
 description text,ticket_url text,price_min numeric,currency text,updated_at timestamptz,duplicate_of_id uuid);
create table cruise_sailings(event_id uuid primary key,organization_id uuid,ship_name text,
 booking_status text,status_checked_at timestamptz,price_includes text[],updated_at timestamptz);
create table community_submissions(id uuid primary key default gen_random_uuid(),content_type text,
 status text default 'pending',data jsonb,submitted_by uuid);
create table listing_owner_audit(id bigserial primary key,claim_id uuid,actor_id uuid,action text,changes jsonb);
insert into organizations values('{ORG}','Operator'),('{OTHER_ORG}','Other operator');
insert into listing_owner_claims values('{CLAIM}','organizations','{ORG}','verified','{OWNER}');
insert into events values('{EVENT}','Sailing','sailing','2027-01-01','2027-01-08',
 'Original copy','https://example.org/book',10,'EUR','{STAMP}',null);
insert into cruise_sailings values('{EVENT}','{ORG}','Ship','on_sale',null,array[]::text[],now());
create function public.has_role_jwt(wanted text) returns boolean language sql stable as $$
 select coalesce(current_setting('request.jwt.claim.app_role',true)=wanted,false) $$;
create table cities(id uuid primary key,country_id uuid,latitude numeric,longitude numeric,timezone text);
insert into cities values('{CITY}','{OTHER_ORG}',1,2,'UTC');
alter table organizations add column duplicate_of_id uuid,add column status text default 'active',
 add column created_at timestamptz default now(),add column roles text[] default '{{}}';
alter table events add column event_type text default 'cruise',add column edition text,
 add column city_id uuid,add column country_id uuid,add column latitude numeric,add column longitude numeric,
 add column timezone text,add column website text,add column data_source text,add column external_id text,
 add column status text,add column field_provenance jsonb;
alter table cruise_sailings add column cruise_line text,add column sailing_type text,add column crowd text,
 add column nights smallint,add column return_city_id uuid,add column region text;
alter table community_submissions add column submitted_at timestamptz default now(),
 add column promoted_to_id uuid,add column promoted_to_table text,add column reviewed_by uuid,
 add column reviewed_at timestamptz;
create table cruise_ports(event_id uuid,seq smallint,day_number smallint,port_date date,is_sea_day boolean,
 city_id uuid,arrive_time time,depart_time time,is_overnight boolean,status text,note text);
"""

with tempfile.TemporaryDirectory(prefix='qg-cruise-owner-') as directory:
    data = str(Path(directory) / 'db')
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],
                   check=True, stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'), '-D', data, '-l', directory+'/pg.log']
    subprocess.run(control+['-o', f'-k {directory} -p 55496 -c listen_addresses= -c fsync=off', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    args = [str(PG/'psql'), '-XqAt', '-h', directory, '-p', '55496', '-d', 'postgres',
            '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']
    processes = []

    def run(statement, *, error=None):
        result = subprocess.run(args, input=statement, text=True, capture_output=True)
        if error:
            assert result.returncode != 0 and error in result.stderr, result.stderr or result.stdout
        else:
            assert result.returncode == 0, result.stderr
        return result.stdout.strip().splitlines()[-1] if result.stdout.strip() else ''

    def as_user(statement, person=OWNER):
        return f"begin;set local role authenticated;select set_config('request.jwt.claim.sub','{person}',true);{statement};commit;"

    def as_admin(statement):
        return as_user("select set_config('request.jwt.claim.app_role','admin',true);"+statement)

    def update(changes, stamp=STAMP):
        return f"select public.update_managed_cruise('{EVENT}',$json${json.dumps(changes)}$json$,'{stamp}')"

    def reset():
        run(f"update listing_owner_claims set status='verified';update cruise_sailings set organization_id='{ORG}';"
            f"update events set description='Original copy',updated_at='{STAMP}';"
            'truncate community_submissions,listing_owner_audit;')

    def blocked_call(locked_statement, call, application):
        locker = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True, bufsize=1)
        processes.append(locker)
        locker.stdin.write('begin;'+locked_statement+";select 'LOCK_READY';\n")
        locker.stdin.flush()
        while locker.stdout.readline().strip() != 'LOCK_READY':
            if locker.poll() is not None:
                raise AssertionError(locker.stderr.read())
        env = dict(os.environ, PGAPPNAME=application)
        writer = subprocess.Popen(args+['-c', as_user(call)], stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True, env=env)
        processes.append(writer)
        deadline = time.monotonic()+10
        while run(f"select count(*) from pg_stat_activity where application_name='{application}' and wait_event_type='Lock'") != '1':
            assert writer.poll() is None, writer.communicate()
            assert time.monotonic() < deadline, 'Writer never reached the expected lock'
            time.sleep(.01)
        locker.stdin.write('commit;\n\\q\n')
        locker.stdin.flush()
        locker.communicate(timeout=5)
        output, error = writer.communicate(timeout=5)
        return writer.returncode, output, error

    try:
        run(schema+url_validator+save_sql+accept_sql+"""
          revoke all on function public.accept_cruise_submission(uuid,uuid,jsonb) from public,anon;
          grant execute on function public.accept_cruise_submission(uuid,uuid,jsonb) to authenticated,service_role;
        """+operator_sql+operator_sql)
        run('set role anon;select public.my_managed_cruises()', error='42501')
        run(as_user(f"select public.cruise_owner_claim('{EVENT}')"), error='42501')
        assert run(as_user('select public.my_managed_cruises()', OTHER)) == '[]'
        assert len(json.loads(run(as_user('select public.my_managed_cruises()')))) == 1
        run(as_user(update({'description': 'Wrong owner'}), OTHER), error='42501')
        saved = json.loads(run(as_user(update({'description': 'Operator copy', 'booking_status': 'limited'}))))
        assert saved['description'] == 'Operator copy' and saved['status_checked_at']
        assert run('select count(*) from listing_owner_audit') == '1'
        run(as_user(update({'description': 'Stale copy'})), error='40001')
        run(as_user(update({'title': 'Forbidden'}, saved['updated_at'])), error='42501')
        run(as_user(update({'price_min': '5', 'currency': ''}, saved['updated_at'])), error='22023')
        for url in ['http://localhost/book', 'http://127.0.0.1/book', 'http://192.168.1.2/book',
                    'https://user@example.org/book', 'http://example.internal/book']:
            run(as_user(update({'ticket_url': url}, saved['updated_at'])), error='22023')
        change_call = f"select public.request_cruise_change('{EVENT}',$json${request}$json$)"
        requested_id = run(as_user(change_call))
        assert run("select data#>>'{cruise,organizer,organization_id}' from community_submissions") == ORG
        run(as_user(change_call), error='23505')
        accept_call = f"select public.accept_cruise_submission('{requested_id}','{EVENT}')"
        run(as_user(accept_call), error='42501')
        run(as_admin(accept_call))
        accepted = run("select title||'|'||start_date::date||'|'||end_date::date from events")
        assert accepted == 'Corrected sailing|2027-02-01|2027-02-10', accepted
        assert run('select ship_name from cruise_sailings') == 'Operator ship'
        assert run('select city_id from cruise_ports') == CITY
        run(as_user(update({'description': 'From a pre-review form'}, saved['updated_at'])), error='40001')
        ordinary = json.loads(request)
        ordinary['title'] = 'An ordinary attach must preserve the published title'
        ordinary['start_date'] = '2028-01-01'
        ordinary['end_date'] = '2028-01-08'
        ordinary_id = run(f"insert into community_submissions(content_type,data,submitted_by) values('cruise',$json${json.dumps(ordinary)}$json$,'{OWNER}') returning id")
        run(as_admin(f"select public.accept_cruise_submission('{ordinary_id}','{EVENT}')"))
        assert run("select title||'|'||start_date::date||'|'||end_date::date from events") == accepted
        run(f"update listing_owner_claims set status='withdrawn';")
        run(as_user(update({'description': 'Withdrawn'}, saved['updated_at'])), error='42501')
        print('PASS: ownership, optimistic edits, URL validation, audit, request uniqueness, reviewed corrections and ordinary attach preservation')

        reset()
        result = blocked_call(
            f"select id from events where id='{EVENT}' for update;update listing_owner_claims set status='withdrawn'",
            update({'description': 'Unauthorized after withdrawal'}), 'cruise-owner-withdrawal')
        assert result[0] != 0 and '42501' in result[2], 'Blocked edit accepted a withdrawn claim: '+str(result)
        assert run('select description from events') == 'Original copy'
        assert run('select count(*) from listing_owner_audit') == '0'

        reset()
        result = blocked_call(
            f"select pg_advisory_xact_lock(hashtextextended('cruise-change:{EVENT}',0));"
            f"update cruise_sailings set organization_id='{OTHER_ORG}'",
            change_call, 'cruise-owner-reassignment')
        assert result[0] != 0 and '42501' in result[2], 'Blocked request accepted another operator: '+str(result)
        assert run('select count(*) from community_submissions') == '0'
        assert run('select count(*) from listing_owner_audit') == '0'
        print('PASS: claim withdrawal and organization reassignment while writes wait on locks')
    finally:
        for process in processes:
            if process.poll() is None:
                process.terminate()
                process.communicate(timeout=5)
        subprocess.run(control+['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
