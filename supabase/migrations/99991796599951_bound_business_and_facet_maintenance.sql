-- Source contracts alone cost ~30ms per organization; 2,000 consumes about
-- half the complete transaction budget before findings, brands and snapshots.
-- 200 every 15 minutes still covers 19,200 organizations/day.
do $patch$
declare source text; code text; before_text text; after_text text;
begin
  source:=pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure);
  code:=regexp_replace(pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure),'--[^'||chr(10)||']*','','g');
  before_text:='quality_checked_at NULLS FIRST,id LIMIT 2000'||chr(10);
  after_text:='quality_checked_at NULLS FIRST,id LIMIT 200'||chr(10);
  if position(after_text in code)=0 then
    if (length(code)-length(replace(code,before_text,'')))/length(before_text)<>1 then
      raise exception 'Unexpected business quality batch query';
    end if;
    execute replace(source,before_text,after_text);
  end if;
end
$patch$;

-- The source SELECT measured 36s before concurrent-refresh temp-table work.
-- Keep readers available and give the matching join transaction-local memory.
create or replace function public.run_marketplace_facet_base_refresh()
returns jsonb language plpgsql security definer
set search_path to 'public','pg_temp' set work_mem to '64MB'
as $function$
declare v_start timestamptz:=clock_timestamp();
begin
  if not pg_try_advisory_xact_lock(hashtext('marketplace_facet_base_refresh')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  refresh materialized view concurrently api_private.marketplace_facet_base;
  return jsonb_build_object('rows',(select count(*)from api_private.marketplace_facet_base),
    'elapsed_ms',round(extract(epoch from clock_timestamp()-v_start)*1000));
end
$function$;

do $restore$
declare job record; command_text text; job_name text;
begin
  for job in select * from public.admin_automations where lifecycle_state='auto_paused'
    and slug in('business_brand_quality_refresh','marketplace_facet_base_refresh')
  loop
    command_text:=case job.slug when 'business_brand_quality_refresh'
      then 'SET statement_timeout=''120s''; SELECT public.refresh_business_brand_quality();'
      else 'SET statement_timeout=''120s''; SELECT public.run_marketplace_facet_base_refresh();'end;
    job_name:=coalesce(job.action->>'jobname',job.slug);
    update public.admin_automations set action=coalesce(action,'{}')||jsonb_build_object(
      'type','cron','jobname',job_name,'command',command_text),enabled=true,lifecycle_state='active',
      consecutive_failures=0,consecutive_partials=0,last_run_status=null where slug=job.slug;
    perform cron.schedule(job_name,job.schedule,public.admin_automation_effective_command(job.slug,command_text));
  end loop;
end
$restore$;
