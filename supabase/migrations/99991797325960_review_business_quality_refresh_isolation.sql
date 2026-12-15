-- A slow business-spine repair must not roll back ordinary quality checks.
set local lock_timeout='5s';
do $isolate$
declare definition text;anchor text:='perform public.reconcile_merged_venue_business_spines(20,false);';
begin
 definition:=pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Business quality maintenance contract changed';end if;
 execute replace(definition,anchor,'');
end $isolate$;

select cron.schedule('business_spine_repair','9-59/15 * * * *',$cron$
 set statement_timeout='110s';
 select public.reconcile_merged_venue_business_spines(20,false)
 where exists(select 1 from public.admin_automations where slug='business_brand_quality_refresh' and enabled);
$cron$);
