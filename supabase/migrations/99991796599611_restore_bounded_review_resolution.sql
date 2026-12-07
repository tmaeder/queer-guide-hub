DO $restore$
DECLARE job record;command_text text:='SET statement_timeout=''90s''; SELECT public.run_review_automatic_resolution(40,false);';
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='review_automatic_resolution' AND lifecycle_state='auto_paused';
 IF FOUND THEN
  UPDATE public.admin_automations SET action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',coalesce(job.action->>'jobname',job.slug),'command',command_text,'args',jsonb_build_object('p_batch',40,'p_dry_run',false)),
   schedule='* * * * *',enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null WHERE id=job.id;
  PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),'* * * * *',public.admin_automation_effective_command(job.slug,command_text));
 END IF;
END $restore$;
