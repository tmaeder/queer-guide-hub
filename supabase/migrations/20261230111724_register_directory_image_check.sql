insert into public.admin_automations
  (slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
select jobname,
  case jobname when 'directory_check_start' then 'Daily directory image check' else 'Directory image queue' end,
  case jobname when 'directory_check_start' then 'Queue new, edited and retryable directory images at 06:30 Europe/Zurich.'
    else 'Process queued image URLs, then clean directory links and confirmed missing images. Sleeps between runs.' end,
  'system',true,'{"type":"schedule"}','[]',
  jsonb_build_object('type','cron','jobname',jobname,'command',command),
  schedule,'active'
from cron.job where jobname in ('directory_image_worker','directory_check_start')
on conflict(slug) do nothing;
