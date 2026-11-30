#!/usr/bin/env python3
"""Compare unchanged case expressions across varied payloads, nulls and grouping keys."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[3]
PG=Path(os.environ.get('PG_BINDIR','/opt/homebrew/opt/postgresql@17/bin'))
M=ROOT/'supabase/migrations'
source=(M/'20261021175220_review_ready_cases_and_research.sql').read_text()
functions='\n'.join(re.findall(r'create function public.review_case_(?:family|key)\(p jsonb\)[\s\S]*?\$\$;',source))
assert functions.count('create function')==2
source_keys=(M/'20261021175735_review_case_read_performance.sql').read_text()
functions+='\n'+re.search(r'create function public.review_case_source_keys[\s\S]*?\$\$;',source_keys).group()
patch=next(M.glob('*_cache_review_case_expressions.sql')).read_text()
source_key_patch=next(M.glob('*_cache_review_source_keys.sql')).read_text()
schema=r"""
create role anon;create role authenticated;create role service_role;
create table inputs(id bigint generated always as identity,p jsonb);
insert into inputs(p)
select jsonb_build_object('queue_type',queue,'content_type',content,'id',id,'entity_id',entity,'meta',meta)
from unnest(array['event-quality','general-review','geography','business-quality','staging',null])queue
cross join unnest(array['city','events',null])content
cross join unnest(array['one','',null])id
cross join unnest(array['entity','',null])entity
cross join jsonb_array_elements('[null,{},{"issue_code":"IMAGE_REUSED","evidence":{"content_hash":"hash"}},
{"issue_code":"IMAGE_CONTENT_REUSED","evidence":{"content_hash":"","images":["a","b"]}},
{"issue_code":"IMAGE_CONTENT_REUSED","evidence":{}},
{"issue_code":"NAMED_VENUE_UNLINKED"},{"review_type":"venue_link_candidate"},
{"review_type":"CITY_LIFECYCLE_UNRESOLVED"},{"checks":{"reason":"No corroborated settlement classification"}},
{"reason_code":"linkage_unresolved"},{"reason_code":"organization_link_pending"},{"reason_code":"other"}]')meta;
insert into inputs(p)values(null),('null'),('{}'),('[]'),('"text"');
"""
before=r"""
revoke all on function review_case_family(jsonb),review_case_key(jsonb)from public;
grant execute on function review_case_family(jsonb),review_case_key(jsonb)to service_role;
create table security_before as select oid,proowner,proacl,proconfig,prosecdef,provolatile from pg_proc where oid in('review_case_family(jsonb)'::regprocedure,'review_case_key(jsonb)'::regprocedure,'review_case_source_keys(jsonb)'::regprocedure);
create table baseline as select id,review_case_family(p)family,review_case_key(p)key,review_case_source_keys(jsonb_build_array(p,p))source_keys from inputs;
"""
checks=r"""
do $$begin
if exists(select 1 from baseline b join inputs i using(id)where b.family is distinct from review_case_family(i.p)or b.key is distinct from review_case_key(i.p)or b.source_keys is distinct from review_case_source_keys(jsonb_build_array(i.p,i.p)))then raise exception 'Classifier/key/source semantics changed';end if;
if review_case_source_keys(null)<>array[]::text[]or review_case_source_keys('[]')<>array[]::text[]then raise exception 'Empty/null source keys changed';end if;
begin perform review_case_source_keys('{}');raise exception 'Malformed source members allowed';exception when invalid_parameter_value then null;end;
if exists(select 1 from security_before b join pg_proc p on p.oid=b.oid where row(p.proowner,p.proacl,p.proconfig,p.prosecdef,p.provolatile)is distinct from row(b.proowner,b.proacl,b.proconfig,b.prosecdef,b.provolatile))then raise exception 'Function security or volatility changed';end if;
end$$;
"""
brand_schema=r"""
create table review_queue(id uuid primary key,entity_type text,entity_id uuid,status text,details jsonb);
insert into review_queue
select md5(kind||status)::uuid,kind,md5('record-'||kind)::uuid,status,
 jsonb_build_object('title',kind,'review_type','logo_quality','manual_hold',true)
from unnest(array['city','venue','event','organization','personality','marketplace_brand','unknown'])kind
cross join unnest(array['pending','open','pending_review','review','resolved','rejected'])status;
alter table review_queue enable row level security;
create policy staff_read on review_queue for select to authenticated using(current_setting('test.staff',true)='yes');
grant select on review_queue to authenticated;
create view admin_review_src_general_review with(security_invoker=true,security_barrier=true) as
select id,'general-review'::text queue_type,entity_type content_type,entity_id,details meta,
 case entity_type when 'city' then 'cities' when 'venue' then 'venues' when 'event' then 'events'
 when 'organization' then 'organizations' when 'personality' then 'personalities' else null::text end entity_table
from review_queue where status in('pending','open','pending_review','review');
revoke all on admin_review_src_general_review from public,anon;
grant select on admin_review_src_general_review to authenticated;
create table brand_view_before as select id,to_jsonb(v) value,review_case_family(to_jsonb(v)) family,review_case_key(to_jsonb(v)) key from admin_review_src_general_review v;
create table brand_rows_before as select id,to_jsonb(r) value from review_queue r;
create table brand_security_before as select oid,relowner,relacl,reloptions from pg_class where oid='admin_review_src_general_review'::regclass;
"""
brand_checks=r"""
do $test$ begin
 if (select count(*) from admin_review_src_general_review)<>28 then raise exception 'Review visibility changed';end if;
 if exists(select 1 from brand_view_before b full join admin_review_src_general_review v using(id)
 where b.id is null or v.id is null or b.value-'entity_table' is distinct from to_jsonb(v)-'entity_table'
 or b.family is distinct from review_case_family(to_jsonb(v)) or b.key is distinct from review_case_key(to_jsonb(v))
 or (v.content_type='marketplace_brand' and v.entity_table is distinct from 'marketplace_brands')
 or (v.content_type<>'marketplace_brand' and v.entity_table is distinct from b.value->>'entity_table'))
 then raise exception 'Record mapping or unrelated case data changed';end if;
 if exists(select 1 from brand_rows_before b join review_queue r using(id) where b.value is distinct from to_jsonb(r))
 then raise exception 'Review content or human hold changed';end if;
 if exists(select 1 from brand_security_before b join pg_class c on c.oid=b.oid
 where row(b.oid,b.relowner,b.relacl,b.reloptions) is distinct from row(c.oid,c.relowner,c.relacl,c.reloptions))
 or has_table_privilege('anon','admin_review_src_general_review','select')
 then raise exception 'View security or ACL changed';end if;
end $test$;
set role authenticated;
set test.staff='no';
do $test$ begin
 if exists(select 1 from admin_review_src_general_review) then raise exception 'Non-staff visibility expanded';end if;
end $test$;
set test.staff='yes';
do $test$ begin
 if (select count(*) from admin_review_src_general_review)<>28
 or (select count(*) from admin_review_src_general_review where content_type='marketplace_brand' and entity_table='marketplace_brands')<>4
 then raise exception 'Staff cannot load mapped brand records';end if;
end $test$;
reset role;
"""
brand_patch=next(M.glob('*_review_brand_record_context.sql')).read_text()
with tempfile.TemporaryDirectory(prefix='qg-case-expressions-')as tmp:
    data=str(Path(tmp)/'data')
    subprocess.run([str(PG/'initdb'),'-D',data,'-A','trust','--no-locale','--encoding=UTF8'],check=True,stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'),'-D',data,'-l',str(Path(tmp)/'postgres.log'),'-o',f'-k {tmp} -p 55495 -c listen_addresses=','-w','start'],check=True,stdout=subprocess.DEVNULL)
    try:
        r=subprocess.run([str(PG/'psql'),'-X','-h',tmp,'-p','55495','-d','postgres','-v','ON_ERROR_STOP=1'],input=schema+functions+before+patch+patch+source_key_patch+source_key_patch+checks+brand_schema+'begin;'+brand_patch+brand_patch+brand_checks+'commit;',text=True,capture_output=True)
        if r.returncode:raise RuntimeError(r.stderr)
    finally:
        subprocess.run([str(PG/'pg_ctl'),'-D',data,'-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL)
print('PASS: 1,949 case payloads and 28 visible review mappings; brand record routes, human holds, RLS, ACLs, owner, security options and idempotence preserved')
