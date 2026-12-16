-- Resume must restore a cron removed by auto-pause immediately, rather than
-- leave an enabled registry row waiting for the nightly reconciler.
begin;
set local lock_timeout='5s';
do $patch$
declare definition text;anchor text:='  return jsonb_build_object(';
begin
 definition:=regexp_replace(regexp_replace(
  pg_get_functiondef('api_private.admin_automation_set_enabled(text,boolean)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
  or position('where id = v_row.id' in definition)=0 then
  raise exception 'Automation toggle contract changed';
 end if;
 definition:=replace(definition,anchor,$schedule$
  if p_enabled and v_row.schedule is not null and v_row.action->>'command' is not null then
    if public.admin_automation_effective_command(v_row.slug,v_row.action->>'command') is not null then
      perform cron.schedule(coalesce(v_row.action->>'jobname',v_row.slug),v_row.schedule,
        public.admin_automation_effective_command(v_row.slug,v_row.action->>'command'));
    end if;
  elsif not p_enabled and exists(select 1 from cron.job where jobname=coalesce(v_row.action->>'jobname',v_row.slug)) then
    perform cron.unschedule(coalesce(v_row.action->>'jobname',v_row.slug));
  end if;
$schedule$||anchor);
 execute definition;
end $patch$;

-- Both review controls share the lifecycle, audit and scheduling boundary.
create or replace function public.set_jev_review_enabled(p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $fn$
begin
 perform public.admin_automation_set_enabled('review_jev',p_enabled);
end $fn$;
commit;
