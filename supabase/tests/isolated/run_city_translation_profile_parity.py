#!/usr/bin/env python3
"""Keep the optimized nightly city detector aligned with the canonical view."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get("PG_BINDIR", "/opt/homebrew/opt/postgresql@17/bin"))
paths = list((ROOT / "supabase/migrations").glob("99991798518575_city_translation_profile_parity.sql"))
assert len(paths) == 1

schema = """
create role anon;
create role authenticated;
create role service_role;
create schema api_private;
create table fixture_city (
  id integer primary key, seo_indexable boolean, description_i18n jsonb,
  field_provenance jsonb, current_description_hash text, identity_warning boolean
);
insert into fixture_city values
 (1,true,'{"de":"aktuell"}','{"description_i18n":{"source_hash":"current"}}','current',true),
 (2,true,'{"de":"aktuell"}','{"description":{"source_hash":"current"}}','current',false),
 (3,true,'{"de":"alt"}','{"description":{"source_hash":"old"},"description_i18n":{"source_hash":"old"}}','current',true),
 (4,true,'{"de":"unbekannt"}','{}','current',false),
 (5,true,'{}','{}','current',false),
 (6,false,'{"de":"alt"}','{}','current',true);
create view public.city_quality_profile as
 select f.id,
   case when f.seo_indexable and f.description_i18n <> '{}'::jsonb
     and coalesce((f.field_provenance -> 'description'::text) ->> 'source_hash'::text,''::text) <> f.current_description_hash
     and coalesce((f.field_provenance -> 'description_i18n'::text) ->> 'source_hash'::text,''::text) <> f.current_description_hash
     then 'CITY_TRANSLATION_STALE'::text end translation_issue,
   case when f.identity_warning then 'CITY_IDENTITY_AMBIGUOUS'::text end identity_issue
 from fixture_city f;
create function public._city_quality_full_profile()
 returns setof public.city_quality_profile language sql stable security invoker
 set search_path=public as $body$
  select f.id,
  CASE WHEN f.seo_indexable AND f.description_i18n <> '{}'::jsonb AND COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash THEN 'CITY_TRANSLATION_STALE'::text END translation_issue,
  case when f.identity_warning then 'CITY_IDENTITY_AMBIGUOUS'::text end identity_issue
  from public.fixture_city f
 $body$;
revoke all on function public._city_quality_full_profile() from public,anon,authenticated;
grant execute on function public._city_quality_full_profile() to service_role;
create table fixture_worklist (id integer,work_stage text,item jsonb);
insert into fixture_worklist values
 (1,'blocked','{"meta":{"review_type":"CITY_TRANSLATION_STALE"}}'),
 (2,'blocked','{"meta":{"review_type":"city_link_conflict"}}'),
 (3,'blocked','{"meta":{"review_type":"city_map_coordinates_unresolved"}}'),
 (4,'blocked','{"meta":{"review_type":"other_proposal"}}'),
 (5,'ready','{"meta":{"review_type":"other_proposal"}}');
create function api_private.run_review_default_deny(p_batch integer default 100,p_dry_run boolean default true)
 returns jsonb language sql security definer set search_path=''
 as $body$
 select coalesce(jsonb_agg(id order by id),'[]'::jsonb)
 from (
  select wl.id from public.fixture_worklist wl
  where wl.work_stage='blocked'
   and coalesce(wl.item #>> '{meta,review_type}', '') not in ('city_map_coordinates_unresolved','city_link_conflict')
  order by wl.id limit p_batch
 ) c
 $body$;
revoke all on function api_private.run_review_default_deny(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.run_review_default_deny(integer,boolean) to service_role;
create temp table before_meta as
 select oid,(to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults') || jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid)) metadata from pg_proc p
 where oid in ('public._city_quality_full_profile()'::regprocedure,
   'api_private.run_review_default_deny(integer,boolean)'::regprocedure);
create temp table before_rows as select * from fixture_city;
create temp table before_view as select pg_get_viewdef('public.city_quality_profile'::regclass) def;
do $$begin
 if not exists(select 1 from public._city_quality_full_profile() where id=1 and translation_issue='CITY_TRANSLATION_STALE') then
  raise exception 'Old helper did not reproduce mismatch'; end if;
 if api_private.run_review_default_deny(100,true) <> '[1,4]'::jsonb then
  raise exception 'Old default deny fixture did not reproduce incorrect routing'; end if;
end$$;
"""

checks = """
do $$begin
 if exists((select * from public._city_quality_full_profile() except select * from public.city_quality_profile)
   union all (select * from public.city_quality_profile except select * from public._city_quality_full_profile())) then
  raise exception 'Optimized profile and canonical view disagree'; end if;
 if (select array_agg(id order by id) from public._city_quality_full_profile()
     where translation_issue='CITY_TRANSLATION_STALE') is distinct from array[3,4] then
  raise exception 'Current/missing translation stamp or visibility semantics changed'; end if;
 if api_private.run_review_default_deny(100,true) <> '[4]'::jsonb then
  raise exception 'Internal translation exclusion changed unrelated deny routing'; end if;
 if exists(select 1 from before_meta b join pg_proc p on p.oid=b.oid
   where b.metadata is distinct from ((to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults') || jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid)))) then
  raise exception 'Function ownership, ACL or runtime contract changed'; end if;
 if (select def from before_view) is distinct from pg_get_viewdef('public.city_quality_profile'::regclass)
   then raise exception 'Canonical view was changed'; end if;
 if exists((select * from fixture_city except select * from before_rows)
   union all (select * from before_rows except select * from fixture_city)) then
  raise exception 'Migration mutated city rows'; end if;
 if has_function_privilege('anon','public._city_quality_full_profile()','execute')
   or has_function_privilege('authenticated','api_private.run_review_default_deny(integer,boolean)','execute')
  then raise exception 'Function ACL weakened'; end if;
end$$;
"""

with tempfile.TemporaryDirectory(prefix="qg-city-translation-parity-") as tmp:
    data = Path(tmp) / "data"
    subprocess.run([str(PG / "initdb"), "-D", str(data), "-A", "trust", "--no-locale"],
                   check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / "pg_ctl"), "-D", str(data), "-l", str(Path(tmp) / "postgres.log"),
                    "-o", f"-k {tmp} -p 55499 -c listen_addresses=", "-w", "start"],
                   check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG / "psql"), "-h", tmp, "-p", "55499", "-d", "postgres",
                                 "-v", "ON_ERROR_STOP=1"],
                                input=schema + "\nBEGIN;\n" + paths[0].read_text() + checks + "\nROLLBACK;\n",
                                text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
    finally:
        subprocess.run([str(PG / "pg_ctl"), "-D", str(data), "-m", "fast", "-w", "stop"],
                       check=True, stdout=subprocess.DEVNULL)
print("PASS: current translation stamp parity, stale/unknown warnings, unrelated deny routing and unchanged ACL/data")
