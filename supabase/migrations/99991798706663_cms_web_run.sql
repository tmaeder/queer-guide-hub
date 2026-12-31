-- One fixed cohort. Never re-seed on deploy or override an operator's stop.
create table if not exists api_private.cms_web_run_20261231 as
 select source_table,source_id,web_checked_at,web_verdict
 from api_private.cms_relevance where web_input?'discover';
do $$begin
 if not exists(select from pg_constraint where conrelid='api_private.cms_web_run_20261231'::regclass and contype='p') then
  alter table api_private.cms_web_run_20261231 add primary key(source_table,source_id);
 end if;
end$$;
alter table api_private.cms_web_run_20261231 enable row level security;
revoke all on api_private.cms_web_run_20261231 from public,anon,authenticated;
create index cms_run_pending on api_private.cms_web_run_20261231(source_id) where web_checked_at is null;

-- Save actual outcomes only. Staging, leases and changed inputs are not checks.
create function api_private.record_cms_web_run() returns trigger language plpgsql set search_path='' as $$
begin
 update api_private.cms_web_run_20261231
 set web_checked_at=new.web_checked_at,web_verdict=new.web_verdict
 where source_table=new.source_table and source_id=new.source_id
 and (web_checked_at is null or web_verdict='unavailable');
 return null;
end$$;
revoke all on function api_private.record_cms_web_run() from public,anon,authenticated;
create trigger record_cms_web_run after update of web_checked_at on api_private.cms_relevance
 for each row when (new.web_checked_at is not null and old.web_checked_at is distinct from new.web_checked_at)
 execute function api_private.record_cms_web_run();
update api_private.cms_web_run_20261231 b set web_checked_at=a.web_checked_at,web_verdict=a.web_verdict
 from api_private.cms_relevance a where a.source_table=b.source_table and a.source_id=b.source_id
 and a.web_checked_at is not null and (b.web_checked_at is null or b.web_verdict='unavailable');

create view api_private.cms_web_run_status with (security_invoker=true) as
 select count(*) total,count(b.web_checked_at) attempted,
 count(*) filter(where b.web_checked_at is null and a.web_due is not null) pending,
 count(*) filter(where b.web_checked_at is null and a.web_due is null) excluded_or_deleted,
 count(*) filter(where b.web_verdict in ('confirmed','unclear','mismatch') and b.web_checked_at is not null) pages_read,
 count(*) filter(where b.web_verdict='confirmed') confirmed,
 count(*) filter(where b.web_verdict='unavailable') unavailable,
 count(*) filter(where b.web_verdict='missing' and b.web_checked_at is not null) missing,
 count(*) filter(where b.web_verdict='unsafe') unsafe,max(b.web_checked_at) last_saved
 from api_private.cms_web_run_20261231 b left join api_private.cms_relevance a using(source_table,source_id);
revoke all on api_private.cms_web_run_status from public,anon,authenticated;

-- Spare time in the regular worker is for direct links only, never extra paid searches.
create function public.cms_web_run_claim() returns setof jsonb language sql security definer set search_path='' as $$
 with batch as (
  select a.source_table,a.source_id from api_private.cms_web_run_20261231 b
  join api_private.cms_relevance a using(source_table,source_id)
  where b.web_checked_at is null and a.web_checked_at is null and a.web_due<=now()
    and a.web_revision=a.updated_at and a.score is not null and a.web_input?'discover'
    and a.web_input->'links'->>0 is not null
    and exists(select from public.admin_automations where slug='cms_web_relevance' and enabled and lifecycle_state='active')
    and exists(select from cron.job where jobname='cms_web_relevance' and active)
  order by b.source_id limit 24 for update of a skip locked
 )
 update api_private.cms_relevance a set web_due=now()+interval '4 minutes',web_lease=gen_random_uuid()
 from batch b where a.source_table=b.source_table and a.source_id=b.source_id
 returning a.web_input||jsonb_build_object('lease',a.web_lease,'id',a.source_id,'table',a.source_table)
$$;
revoke all on function public.cms_web_run_claim() from public,anon,authenticated;
grant execute on function public.cms_web_run_claim() to service_role;

-- Extend the existing read-only schedule observer. No auto-resume or separate worker.
do $audit$
declare original text; expanded text;
begin
 original:=pg_get_functiondef('api_private.capture_directory_schedule()'::regprocedure);
 expanded:=replace(original,$old$('directory_check_start'),('directory_image_worker')$old$,
  $new$('directory_check_start'),('directory_image_worker'),('cms-web-stage'),('cms-web-linked-sources'),('cms_web_relevance')$new$);
 if expanded=original then raise exception 'Unexpected schedule observer'; end if;
 execute expanded;
end $audit$;
select api_private.capture_directory_schedule();
notify pgrst,'reload schema';
