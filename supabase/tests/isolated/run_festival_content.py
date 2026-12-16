#!/usr/bin/env python3
"""Check festival deletion and redirect recovery using actual lifecycle functions."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATIONS = ROOT / 'supabase/migrations'


def function(filename, name, delimiter):
    sql = (MIGRATIONS / filename).read_text()
    return re.search(r'create or replace function ' + re.escape(name)
                     + r'\([\s\S]+?' + re.escape(delimiter) + ';', sql, re.I).group()


base = function('20261216115816_content_crud_write_permissions.sql',
                'api_private.assert_content_delete_unused', '$guard$')
for name in ('delete_entity', 'restore_deleted_entity'):
    base += function('20261216115424_unused_taxonomy_delete.sql',
                     'api_private.' + name, '$function$')
patches = ''.join(path.read_text() for suffix in
                  ('_festival_backend_content.sql', '_festival_redirect_recovery.sql',
                   '_festival_revision_registry.sql', '_festival_revision_capture.sql')
                  for path in MIGRATIONS.glob('*' + suffix))
revision_source = (MIGRATIONS / '50010101100000_content_revisions.sql').read_text()
revisions = ''.join(re.search(r'CREATE TABLE IF NOT EXISTS public\.' + name
                             + r'\b[\s\S]+?\n\);', revision_source).group()
                    for name in ('content_versioned_tables', 'content_revisions'))
revisions += function('50010101100000_content_revisions.sql', 'public.log_content_revision', '$$')
country_migration, = MIGRATIONS.glob('*_event_editor_country_codes.sql')
schema = """
create schema api_private; create schema auth;
create role anon; create role authenticated; create role service_role;
grant usage on schema api_private to authenticated;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.assert_admin_or_internal() returns void language plpgsql as $$
begin
 if current_setting('qg.test_admin',true) is distinct from 'yes' then
  raise exception 'Admin required' using errcode='42501';
 end if;
end$$;
create table festivals(id uuid primary key,name text,brand_key text);
create table festival_slug_redirects(slug text primary key,
 festival_id uuid references festivals(id) on delete cascade);
create table countries(id uuid primary key,name text,code text);
insert into countries values('00000000-0000-0000-0000-000000000002','Switzerland','CH');
create table events(id uuid primary key,festival_id uuid references festivals(id) on delete set null,
 country_id uuid references countries(id),country text check(country ~ '^[A-Z]{2}$'));
grant usage on schema public to authenticated;
grant select on countries to authenticated;
grant select,insert,update on events to authenticated;
create table admin_lifecycle_audit(id bigserial primary key,entity_type text,entity_id uuid,
 action text,actor uuid,reason text,row_snapshot jsonb,details jsonb,restored_at timestamptz);
create function public.festival_brand_name(text) returns text language sql immutable as $$select lower($1)$$;
create function public.dedup_despace(text) returns text language sql immutable as $$select trim($1)$$;
"""
FESTIVAL = '00000000-0000-0000-0000-000000000001'

with tempfile.TemporaryDirectory(prefix='qg-festival-content-') as directory:
    data = str(Path(directory) / 'db')
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],
                   check=True, stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'), '-D', data, '-l', directory+'/pg.log']
    subprocess.run(control+['-o', f'-k {directory} -p 55497 -c listen_addresses= -c fsync=off', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    args = [str(PG/'psql'), '-XqAt', '-h', directory, '-p', '55497', '-d', 'postgres',
            '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']

    def run(sql, error=None):
        result = subprocess.run(args, input=sql, text=True, capture_output=True)
        if error:
            assert result.returncode != 0 and error in result.stderr, result.stderr
        else:
            assert result.returncode == 0, result.stderr
        return result.stdout.strip().splitlines()[-1] if result.stdout.strip() else ''

    def admin(sql):
        return "set qg.test_admin='yes';" + sql

    try:
        run(schema + revisions + base + patches + patches)
        for _ in range(2):
            run('begin;' + country_migration.read_text() + 'commit;')
        assert run("select has_function_privilege('authenticated','api_private.normalize_event_country_code()','execute')") == 'f'
        assert run("set role authenticated;insert into events(id,country_id,country) values"
                   "(gen_random_uuid(),'00000000-0000-0000-0000-000000000002','Switzerland') returning country") == 'CH'
        assert run("set role authenticated;update events set country='  SWITZERLAND  ' returning country") == 'CH'
        run("set role authenticated;update events set country='UNKNOWN-COUNTRY'", '23514')
        run("set role authenticated;insert into events(id,country) values(gen_random_uuid(),'Switzerland')", '23514')
        run('delete from events;')
        run(f"insert into festivals(id,name) values('{FESTIVAL}','Test Festival');"
            f"insert into festival_slug_redirects values('old-name','{FESTIVAL}');")
        assert run('select brand_key from festivals') == 'test festival'
        assert run("select op from content_revisions where source_table='festivals'") == 'I'
        run("update festivals set name='Edited Festival';")
        assert run("select after->>'name' from content_revisions where op='U'") == 'Edited Festival'
        delete = f"select api_private.delete_entity('festivals','{FESTIVAL}','test')"
        run(delete, '42501')
        run(f"insert into events(id,festival_id) values(gen_random_uuid(),'{FESTIVAL}');")
        run(admin(delete), '23503')
        assert run('select count(*) from admin_lifecycle_audit') == '0'
        run('delete from events;')
        assert json.loads(run(admin(delete)))['deleted']
        assert run('select count(*) from festival_slug_redirects') == '0'
        assert run("select count(*) from content_revisions where op='D'") == '1'
        audit = run("select id from admin_lifecycle_audit where action='delete'")
        restore = f'select api_private.restore_deleted_entity({audit})'
        run(restore, '42501')
        assert json.loads(run(admin(restore)))['restored']
        assert run('select slug from festival_slug_redirects') == 'old-name'
        assert run('select count(*) from festivals') == '1'
        assert run("select count(*) from content_revisions where op='I'") == '2'
        run(admin(restore), '22023')
        # A conflicting redirect must roll back the restored parent and audit marker.
        run(admin(delete))
        audit = run("select max(id) from admin_lifecycle_audit where action='delete'")
        run("insert into festivals values(gen_random_uuid(),'Other',null);"
            "insert into festival_slug_redirects select 'old-name',id from festivals;")
        run(admin(f'select api_private.restore_deleted_entity({audit})'), '23505')
        assert run(f"select count(*) from festivals where id='{FESTIVAL}'") == '0'
        assert run(f'select restored_at is null from admin_lifecycle_audit where id={audit}') == 't'
        print('PASS: festival usage guards, authorization, atomic delete/restore, redirect recovery, revisions and replay')
        print('PASS: actual Event country trigger normalizes authenticated writes, preserves ISO checks and replays without helper access')
    finally:
        subprocess.run(control+['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
