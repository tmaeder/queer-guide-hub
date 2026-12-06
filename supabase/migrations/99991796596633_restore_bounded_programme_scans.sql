-- One festival/page per invocation avoids the edge CPU ceiling. Every minute
-- preserves roughly the former 16-pages/15-min throughput, with checkpoints.
-- Verify final activation after the matching edge function finishes rollout.
do $restore$
declare job record; job_name text; command_text text;
begin
  select * into job from public.admin_automations where slug='festival_programme_scan' and lifecycle_state='auto_paused';
  if not found then return;end if;
  job_name:=coalesce(job.action->>'jobname',job.slug);
  command_text:=$command$select net.http_post(
    url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/source-festival-programme',
    headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret')),
    body:='{"limit":1}'::jsonb,timeout_milliseconds:=120000);$command$;
  update public.admin_automations set enabled=true,lifecycle_state='active',schedule='* * * * *',
    action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',job_name,'command',command_text),
    consecutive_failures=0,consecutive_partials=0,last_run_status=null where slug=job.slug;
  perform cron.schedule(job_name,'* * * * *',public.admin_automation_effective_command(job.slug,command_text));
end
$restore$;
