\set ON_ERROR_STOP on
begin;
do $$begin
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated;end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon;end if;
end$$;
create function public.event_quality_description_fingerprint(p_description text) returns text
 language sql immutable set search_path to 'public','pg_temp' as $$
 select case when length(v)>=20 then md5(v) else null end from (
 select lower(regexp_replace(btrim(regexp_replace(coalesce(p_description,''),'<[^>]*>',' ','g')),'\s+',' ','g')) v)s
$$;
revoke all on function public.event_quality_description_fingerprint(text) from public,anon,authenticated;
create table public.events(id integer primary key,description text,duplicate_of_id integer);
create index idx_events_quality_description_fingerprint on public.events(public.event_quality_description_fingerprint(description))
 where duplicate_of_id is null and length(btrim(coalesce(description,'')))>=20;
alter table public.events enable row level security;
create policy admin_event_edits on public.events to authenticated using(current_setting('fixture.admin',true)='yes') with check(current_setting('fixture.admin',true)='yes');
grant select,update on public.events to authenticated;
insert into public.events values(1,null,null);
set local fixture.admin='yes';
set local role authenticated;
do $$begin
 begin
  update public.events set description='A source-supported description long enough to maintain the description fingerprint index.' where id=1;
  raise exception 'Expected the pre-fix index permission failure';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin assert (select description is null from public.events where id=1),'Failed write changed the event';end$$;
\ir ../../migrations/99991797280890_review_event_description_fingerprint_access.sql
set local role authenticated;
do $$declare n integer;begin
 update public.events set description='A source-supported description long enough to maintain the description fingerprint index.' where id=1;
 get diagnostics n=row_count;
 assert n=1,'Authorized event edit failed after granting the pure index helper';
 assert public.event_quality_description_fingerprint('A source-supported description') is not null;
end$$;
set local fixture.admin='no';
do $$declare n integer;begin
 update public.events set description='A different description from a user who does not have editing access.' where id=1;
 get diagnostics n=row_count;
 assert n=0,'Helper grant bypassed row-level event access';
end$$;
reset role;
do $$begin
 assert not has_function_privilege('anon','public.event_quality_description_fingerprint(text)','EXECUTE'),'Anonymous execute widened';
 assert not (select prosecdef from pg_proc where oid='public.event_quality_description_fingerprint(text)'::regprocedure),'Helper gained definer privileges';
 assert (select provolatile='i' from pg_proc where oid='public.event_quality_description_fingerprint(text)'::regprocedure),'Helper stopped being immutable';
 assert (select description like 'A source-supported%' from public.events where id=1),'Unauthorized edit changed the record';
 raise notice 'Inline event description index access, rollback and RLS checks passed';
end$$;
rollback;
