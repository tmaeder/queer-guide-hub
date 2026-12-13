alter function public.outxout_claim(uuid,uuid) set statement_timeout='30s';
alter function public.personalities_nonperson_candidates(integer) set statement_timeout='45s';

-- Eight sequential page probes fit the invocation budget; spread equivalent
-- daily throughput over the day instead of eighty probes in one HTTP call.
update public.admin_automations set
 action=jsonb_set(jsonb_set(action,'{job,body,batch_limit}','4'),'{job,timeout_ms}','180000'),
 schedule='23 */3 * * *',updated_at=now()
where slug='existence_deep_probe' and action ? 'job';

-- These workers passed live recovery after the query-budget/edge fixes.
do $$
declare r record; cmd text;
begin
 perform set_config('app.automation_state_reason','Scoped query budgets and deployed worker repairs; resume verified workers',true);
 for r in select * from (values
  ('city_alias_harvest','city-factual-backfill'),
  ('city_factual_sparql','city-factual-backfill'),
  ('event_agentic_enrich','event-agentic-enrich'),
  ('event_image_quality','event-image-quality'),
  ('marketplace_image_optimize','optimize-images-batch'),
  ('backfill-cities-images','backfill-cities-images'),
  ('existence_deep_probe','existence-deep-probe'),
  ('marketplace_relevance_rescore_weekly','marketplace-relevance-rescore')
 ) x(slug,fn) loop
  perform public.job_runtime_adopt_invoke_automation(r.slug,r.fn);
  update public.admin_automations a set enabled=true,lifecycle_state='active',consecutive_failures=0
   where a.slug=r.slug and a.lifecycle_state not in ('retired','completed','consolidated');
  select action->>'command' into cmd from public.admin_automations where slug=r.slug;
  perform cron.schedule(coalesce(a.action->>'jobname',a.slug),a.schedule,cmd)
   from public.admin_automations a where a.slug=r.slug and a.enabled and a.schedule is not null;
 end loop;
end $$;

-- The source changed /events/circuit to an editorial FAQ with validated detail
-- links. The updated parser queues those links; retry only that fixed failure.
update public.outxout_sync_work w set status='pending',attempts=0,error=null,retry_at=now()
from public.outxout_sync_runs r
where w.run_id=r.id and r.phase='collect' and w.status='failed'
 and w.url='https://outxout.com/events/circuit'
 and w.error like '%catalogue RSC contract changed or returned an empty shell%';

notify pgrst,'reload schema';
