-- Production failures waited for event row locks until PostgREST cancelled them.
-- Queue ownership stays first; a busy event releases its lease and retries later.
do $patch$
declare source text; code text; before_text text; after_text text;
begin
  source:=pg_get_functiondef('public.finish_event_gap(uuid,text,uuid,jsonb,jsonb,text,jsonb)'::regprocedure);
  code:=regexp_replace(pg_get_functiondef('public.finish_event_gap(uuid,text,uuid,jsonb,jsonb,text,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g');
  before_text:='select * into e from public.events where id=p_event_id for update;';
  after_text:=$text$begin
   select * into e from public.events where id=p_event_id for update nowait;
 exception when lock_not_available then
   update public.event_gap_queue set lease_token=null,lease_until=null,
     next_attempt_at=now()+interval '5 minutes',last_outcome='capped',
     last_details=coalesce(p_details,'{}')||jsonb_build_object('reason','event_locked'),updated_at=now()
   where event_id=p_event_id and lane=p_lane;
   return jsonb_build_object('outcome','capped','reason','event_locked','fields','[]'::jsonb,
     'next_attempt_at',now()+interval '5 minutes');
 end;$text$;
  if position(after_text in code)=0 then
    if (length(code)-length(replace(code,before_text,'')))/length(before_text)<>1 then
      raise exception 'Unexpected event-gap lock query';
    end if;
    execute replace(source,before_text,after_text);
  end if;
end
$patch$;

do $restore$
declare job record; command_text text;
begin
  select * into job from public.admin_automations where slug='event_image_backfill' and lifecycle_state='auto_paused';
  if not found then return;end if;
  if position('event-image-backfill' in coalesce(job.action->>'command',''))=0 then
    raise exception 'Event image command missing';
  end if;
  update public.admin_automations set enabled=true,lifecycle_state='active',consecutive_failures=0,
    consecutive_partials=0,last_run_status=null where slug=job.slug;
  command_text:=public.admin_automation_effective_command(job.slug,job.action->>'command');
  perform cron.schedule(job.action->>'jobname',job.schedule,command_text);
end
$restore$;
