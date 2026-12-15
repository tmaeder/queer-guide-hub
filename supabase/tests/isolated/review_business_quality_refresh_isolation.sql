\set ON_ERROR_STOP on
begin;
create schema auth;create schema cron;
create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('business_brand_quality_refresh',true);
create table public.fixture_quality_calls(kind text);
create table cron.job(jobname text primary key,schedule text,command text);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$begin
 insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command;
 return 1;end$$;
create function public.repoint_merged_primary_venues(integer,boolean) returns jsonb language plpgsql as $$begin
 insert into public.fixture_quality_calls values('primary');return '{}';end$$;
create function public.reconcile_merged_venue_business_spines(integer,boolean) returns jsonb language plpgsql as $$begin
 if current_setting('fixture.fail_spine',true)='yes' then raise exception using errcode='57014',message='Slow merge repair timed out';end if;
 insert into public.fixture_quality_calls values('spine');return '{}';end$$;
create function public.refresh_business_brand_quality() returns jsonb language plpgsql security definer set search_path='public' as $$
begin
 if auth.uid() is null then
  perform public.repoint_merged_primary_venues(20,false);
  perform public.reconcile_merged_venue_business_spines(20,false);
 end if;
 insert into public.fixture_quality_calls values('quality');
 return jsonb_build_object('checked',true);
end$$;
\ir :quality_refresh_alias_migration
set local fixture.fail_spine='yes';
do $$begin
 begin perform public.refresh_business_brand_quality();raise exception 'Expected pre-fix timeout';exception when query_canceled then null;end;
 assert not exists(select from public.fixture_quality_calls),'Failed refresh leaked partial work';
end$$;
\ir :quality_refresh_isolation_migration
do $$declare command text;begin
 assert public.refresh_business_brand_quality()->>'checked'='true','Slow maintenance blocked ordinary quality checks';
 assert (select count(*)=1 from public.fixture_quality_calls where kind='primary'),'Fast primary repair disappeared';
 assert (select count(*)=1 from public.fixture_quality_calls where kind='quality'),'Quality checker did not finish';
 assert not exists(select from public.fixture_quality_calls where kind='spine'),'Quality refresh still invoked slow repair';
 select j.command into strict command from cron.job j where jobname='business_spine_repair';
 assert command like '%statement_timeout=''110s''%' and command like '%reconcile_merged_venue_business_spines(20,false)%','Repair lost bounded batch/timeout';
 assert (select schedule='9-59/15 * * * *' from cron.job where jobname='business_spine_repair');
 perform set_config('fixture.fail_spine','no',true);
 execute command;
 assert (select count(*)=1 from public.fixture_quality_calls where kind='spine'),'Isolated repair never executed';
 update public.admin_automations set enabled=false;
 execute command;
 assert (select count(*)=1 from public.fixture_quality_calls where kind='spine'),'Paused automation still repaired records';
 assert (select prosecdef from pg_proc where oid='public.refresh_business_brand_quality()'::regprocedure),'Existing function security contract changed';
 raise notice 'Business quality isolation: pre-fix timeout/rollback, independent quality completion, retained primary repair, bounded recurring merge repair and automation pause passed';
end$$;
rollback;
