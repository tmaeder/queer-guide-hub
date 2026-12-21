update public.admin_automations
set action = jsonb_set(action, '{job,priority}', '50'::jsonb)
where slug = 'entity_location_completion' and jsonb_typeof(action->'job') = 'object';

update public.runtime_jobs
set priority = 50
where dedupe_key = 'automation:entity_location_completion'
  and status = 'queued' and priority > 50;
