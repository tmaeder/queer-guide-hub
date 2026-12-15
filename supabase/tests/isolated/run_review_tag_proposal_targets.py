#!/usr/bin/env python3
"""Verify proposal targets, visibility and view security in isolated PostgreSQL."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migration = (ROOT / 'supabase/migrations/99991797332856_review_tag_proposal_targets.sql').read_text()
before = migration.replace("    'locale', s.locale,\n", '').replace("    'field', s.proposed_value->>'field',\n", '')
schema = """
create role anon; create role authenticated;
create table unified_tags(id uuid primary key, name text);
insert into unified_tags values(md5('tag')::uuid, 'Example tag');
create table ai_suggestions(id uuid primary key, entity_type text, entity_id uuid,
 suggestion_type text, confidence numeric, created_at timestamptz default now(),
 locale text, current_value jsonb, proposed_value jsonb, review_notes text,
 source_model text, status text, applied_at timestamptz, expires_at timestamptz);
insert into ai_suggestions(id,entity_type,entity_id,suggestion_type,confidence,locale,
 current_value,proposed_value,status,applied_at,expires_at)
select md5(kind||status||expired||applied||locale)::uuid,kind,
 case when kind='tag' then null else md5('tag')::uuid end,
 case when kind='tag' then 'tag' else 'translation' end,0.9,locale,
 '{"value":"Original"}', '{"field":"description","value":"Proposed"}',status,
 case when applied then now() end,
 now()+case when expired then interval '-1 day' else interval '1 day' end
from unnest(array['unified_tags','tag','events'])kind
cross join unnest(array['pending','approved','rejected'])status
cross join unnest(array[true,false])expired
cross join unnest(array[true,false])applied
cross join unnest(array['pt','fr'])locale;
alter table ai_suggestions enable row level security;
alter table unified_tags enable row level security;
create policy staff_read on ai_suggestions for select to authenticated
 using(current_setting('test.staff',true)='yes');
create policy staff_read on unified_tags for select to authenticated
 using(current_setting('test.staff',true)='yes');
grant select on ai_suggestions,unified_tags to authenticated;
"""
baseline = """
revoke all on admin_review_src_tag_enrichment from public,anon;
grant select on admin_review_src_tag_enrichment to authenticated;
create table before_rows as select id,to_jsonb(v) value from admin_review_src_tag_enrichment v;
create table before_security as select oid,relowner,relacl,reloptions from pg_class
 where oid='admin_review_src_tag_enrichment'::regclass;
"""
checks = """
do $$ begin
 if exists(select 1 from before_rows b full join admin_review_src_tag_enrichment v using(id)
 where b.id is null or v.id is null
 or b.value-'meta' is distinct from to_jsonb(v)-'meta'
 or b.value->'meta' is distinct from (v.meta-'locale'-'field')) then
  raise exception 'Proposal population or payload changed'; end if;
 if exists(select 1 from admin_review_src_tag_enrichment v join ai_suggestions s using(id)
 where v.meta->>'locale' is distinct from s.locale
 or v.meta->>'field' is distinct from s.proposed_value->>'field') then
  raise exception 'Proposal target missing'; end if;
 if exists(select 1 from before_security b join pg_class c using(oid)
 where row(b.relowner,b.relacl,b.reloptions) is distinct from row(c.relowner,c.relacl,c.reloptions))
 or has_table_privilege('anon','admin_review_src_tag_enrichment','select') then
  raise exception 'View security changed'; end if;
end $$;
set role authenticated; set test.staff='no';
do $$ begin if exists(select 1 from admin_review_src_tag_enrichment) then
 raise exception 'Non-staff can read proposals'; end if; end $$;
set test.staff='yes';
do $$ begin if (select count(*) from admin_review_src_tag_enrichment)<>12 then
 raise exception 'Staff proposal population incorrect'; end if; end $$;
"""
with tempfile.TemporaryDirectory(prefix='qg-review-targets-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', data, '-l', str(Path(tmp)/'postgres.log'), '-o', f'-k {tmp} -p 55496 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG/'psql'), '-X', '-h', tmp, '-p', '55496', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=schema+before+baseline+migration+migration+checks, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: 72 proposal variants; metadata, population, payloads, RLS, ACLs and idempotence verified')
