-- The worklist refresh wrote every changed case in ONE statement and committed all or nothing. On
-- 2026-12-24 that statement hit its 180s timeout three times (each time inside the case upsert and
-- its row triggers), rolled back, and faced the same backlog plus more on the next run. Auto-pause
-- then stopped it: finished cases stayed visible and no new case appeared for two days.
--
-- The refresh now groups the sources first, closes finished cases, then upserts only changed cases
-- in chunks of 50 until a time budget is spent. Whatever it managed is committed, so a backlog
-- shrinks with every run. Measured on production in a rolled-back transaction on 2026-12-26: 5,912
-- pending writes in 17s including 13s of grouping. Why the single statement was so much slower was
-- not isolated; the time budget is what makes the job safe whatever the cause.
set local lock_timeout='5s';

create table if not exists api_private.review_worklist_sync_state (
 singleton boolean primary key default true check (singleton),
 last_run_at timestamptz not null,
 last_complete_at timestamptz,
 source_cases integer not null default 0,
 pending_writes integer not null default 0,
 written integer not null default 0,
 closed integer not null default 0,
 elapsed_ms integer not null default 0
);
revoke all on api_private.review_worklist_sync_state from public,anon,authenticated;
grant select on api_private.review_worklist_sync_state to service_role;

do $patch$
declare v_src text:=pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure);
 v_from integer; v_to integer; v_head text; v_tail text;
 c_decl constant text:='v_started timestamptz:=clock_timestamp();';
 c_temp constant text:='create temporary table if not exists review_worklist_refresh_ids(id uuid primary key) on commit drop;
 truncate review_worklist_refresh_ids;';
 c_write constant text:=', saved as (';
 c_close constant text:='where active and not exists(select 1 from review_worklist_refresh_ids x where x.id=c.id);';
 c_auto constant text:='update public.admin_automations set last_run_at=v_started,last_run_status=''success'' where slug=''review_worklist_refresh'';';
 c_ret constant text:='jsonb_build_object(''cases'',v_count,';
 a text;
begin
 if position('review_worklist_next' in v_src)>0 then
  raise notice 'worklist refresh is already incremental';return;end if;
 foreach a in array array[c_decl,c_temp,c_write,c_close,c_auto,c_ret] loop
  if (length(v_src)-length(replace(v_src,a,'')))/length(a)<>1 then
   raise exception 'worklist refresh anchor is not unique: %',a;end if;
 end loop;
 v_src:=replace(v_src,c_decl,c_decl||' v_closed integer:=0; v_written integer:=0; v_pending integer:=0; v_done integer:=0; v_chunk integer;');
 v_src:=replace(v_src,c_temp,'drop table if exists pg_temp.review_worklist_next;
 drop table if exists pg_temp.review_worklist_todo;
 create temporary table review_worklist_next(id uuid primary key,case_key text,family text,required_role text,
  item jsonb,members jsonb,fingerprint text,created_at timestamptz,stage text) on commit drop;');
 v_from:=position(c_write in v_src);
 v_to:=position(c_close in v_src)+length(c_close);
 v_head:=left(v_src,v_from-1);
 v_tail:=substr(v_src,v_to);
 v_src:=v_head||$body$
 insert into review_worklist_next(id,case_key,family,required_role,item,members,fingerprint,created_at,stage)
 select id,case_key,family,required_role,item,members,fingerprint,created_at,
  case when family in ('city_identity','business_link','venue') then 'research' else 'ready' end from grouped
 $q$,v_union);
 get diagnostics v_count=row_count;
 -- Finished cases leave first: a decided case that is still listed wastes a reviewer's time.
 update public.admin_review_cases c set active=false,updated_at=now()
 where c.active and not exists(select 1 from review_worklist_next x where x.id=c.id);
 get diagnostics v_closed=row_count;
 -- Never-written cases first, then the least recently written, so a case whose evidence keeps
 -- changing cannot hold the others back.
 create temporary table review_worklist_todo on commit drop as
 select n.id,row_number() over(order by c.updated_at nulls first,n.created_at,n.id) ordinal
 from review_worklist_next n left join public.admin_review_cases c on c.id=n.id
 where c.id is null or row(c.stage,c.required_role,c.item,c.members,c.fingerprint,c.active)
  is distinct from row(n.stage,n.required_role,n.item,n.members,n.fingerprint,true);
 get diagnostics v_pending=row_count;
 create unique index on pg_temp.review_worklist_todo(ordinal);
 analyze pg_temp.review_worklist_todo;
 while v_done<v_pending and clock_timestamp()<v_started+interval '100 seconds' loop
  insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,active,created_at,updated_at)
  select n.id,n.case_key,n.family,n.stage,n.required_role,n.item,n.members,n.fingerprint,true,n.created_at,clock_timestamp()
  from review_worklist_todo t join review_worklist_next n on n.id=t.id
  where t.ordinal>v_done and t.ordinal<=v_done+50
  on conflict(id) do update set stage=excluded.stage,required_role=excluded.required_role,item=excluded.item,
   members=excluded.members,fingerprint=excluded.fingerprint,active=true,updated_at=excluded.updated_at;
  get diagnostics v_chunk=row_count;
  v_written:=v_written+v_chunk; v_done:=v_done+50;
 end loop;
 v_pending:=greatest(v_pending-v_done,0);$body$||v_tail;
 v_src:=replace(v_src,c_auto,c_auto||$state$
 insert into api_private.review_worklist_sync_state as s(last_run_at,last_complete_at,source_cases,pending_writes,written,closed,elapsed_ms)
 values(v_started,case when v_pending=0 then v_started end,v_count,v_pending,v_written,v_closed,
  (extract(epoch from clock_timestamp()-v_started)*1000)::integer)
 on conflict(singleton) do update set last_run_at=excluded.last_run_at,
  last_complete_at=coalesce(excluded.last_complete_at,s.last_complete_at),source_cases=excluded.source_cases,
  pending_writes=excluded.pending_writes,written=excluded.written,closed=excluded.closed,elapsed_ms=excluded.elapsed_ms;$state$);
 v_src:=replace(v_src,c_ret,c_ret||'''written'',v_written,''closed'',v_closed,''pending'',v_pending,');
 execute v_src;
end $patch$;

-- One status for the review page and the nightly health check. Paused, stale and catching up are
-- separate states: a list that has not synced must never look like an up-to-date one.
create or replace function public.get_admin_review_sync_status()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare a public.admin_automations; s api_private.review_worklist_sync_state; v_age numeric;
begin
 if auth.uid() is not null then
  if not coalesce(public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]),false) then
   raise exception 'Staff access required' using errcode='42501';end if;
 else perform public.assert_admin_or_internal();end if;
 select * into a from public.admin_automations where slug='review_worklist_refresh';
 select * into s from api_private.review_worklist_sync_state;
 v_age:=extract(epoch from now()-s.last_run_at)/60;
 return jsonb_build_object(
  'state',case when a.slug is null or not a.enabled then 'paused'
   when s.last_run_at is null or v_age>60 then 'stale'
   when s.pending_writes>0 then 'catching_up' else 'current' end,
  'auto_paused',coalesce(a.lifecycle_state='auto_paused',false),
  'last_run_at',s.last_run_at,'last_complete_at',s.last_complete_at,
  'pending_cases',coalesce(s.pending_writes,0),'source_cases',s.source_cases,
  'consecutive_failures',a.consecutive_failures,'elapsed_ms',s.elapsed_ms);
end $fn$;
revoke all on function public.get_admin_review_sync_status() from public,anon;
grant execute on function public.get_admin_review_sync_status() to authenticated,service_role;

-- Resume. Every 15 minutes: a run now has a bounded cost, and three hours is too long for a decided
-- case to stay on the list. The registry stays canonical; pg_cron gets its derived command.
update public.admin_automations set enabled=true,lifecycle_state='active',consecutive_failures=0,
 schedule='12-59/15 * * * *',updated_at=now()
where slug='review_worklist_refresh';
select cron.schedule('review_worklist_refresh',schedule,
 public.admin_automation_effective_command(slug,action->>'command'))
from public.admin_automations where slug='review_worklist_refresh';

-- A rebuilt or CI database has no registry rows, so there is nothing to resume there.
do $verify$
begin
 if exists(select 1 from public.admin_automations where slug='review_worklist_refresh') then
  if not exists(select 1 from public.admin_automations where slug='review_worklist_refresh'
   and enabled and lifecycle_state='active') then raise exception 'worklist refresh is not enabled';end if;
  if not exists(select 1 from cron.job where jobname='review_worklist_refresh' and active
   and command like '%refresh_admin_review_worklist%') then raise exception 'worklist refresh is not scheduled';end if;
 end if;
 if has_function_privilege('anon','public.get_admin_review_sync_status()','execute') then
  raise exception 'anon can read the review sync status';end if;
end $verify$;
