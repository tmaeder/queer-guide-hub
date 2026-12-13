-- Keep registry and existing pg_cron jobs aligned, preserving their commands
-- and per-job budgets. Native RPC cron rows are not rescheduled by registry updates.
do $$
declare definition text:=pg_get_functiondef('public.run_event_quality_cluster_refresh()'::regprocedure);
begin
 if position('from _stale order by id limit 250' in definition)>0 then
  execute replace(definition,'from _stale order by id limit 250','from _stale order by id limit 1000');
 elsif position('from _stale order by id limit 1000' in definition)=0 then
  raise exception 'Bounded fingerprint warm-up anchor missing';
 end if;
end $$;
update public.admin_automations set schedule='7,22,37,52 * * * *',updated_at=now()
 where slug='event_quality_cluster_refresh';
select cron.alter_job(c.jobid,schedule:=a.schedule)
from public.admin_automations a join cron.job c on c.jobname=coalesce(a.action->>'jobname',a.slug)
where a.enabled and a.lifecycle_state='active' and c.schedule is distinct from a.schedule
 and a.slug in('admin_automation_runs_purge','event_dates_rebuild','country_completeness_recompute',
 'news_podcast_artwork_fill','news_source_episode_count','review_queue_retention',
 'event_programme_link','event_quality_cluster_refresh','marketplace_register_brands');
