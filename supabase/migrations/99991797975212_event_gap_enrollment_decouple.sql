-- Event gap enrollment runs in its own job; claims never enroll (2026-12-22).
--
-- claim_event_gaps() did the lane's enrollment scan (prune + insert, throttled
-- to every 30 minutes by event_gap_enrollment_state) inside the claim. On the
-- image lane that scan now takes longer than the caller's statement timeout:
-- measured on prod, prune 11.2 s and the insert's scan 11 s+ before the claim
-- itself (5.1 s), all against a 45 s limit. A timeout rolls back the throttle
-- stamp with everything else, so the next claim enrolls again and times out
-- again. The image lane last enrolled 2026-12-21 00:03; every claim since has
-- failed with "canceling statement due to statement timeout", and
-- event_image_backfill auto-paused on it.
--
-- Now a normal claim only enrolls when app.event_gap_enroll = 'on' (explicit
-- p_event_ids still always enroll). run_event_gap_enrollment(lane) sets it and
-- claims nothing (p_limit 0), from a pure-SQL cron with its own 170 s timeout.
-- A function-level SET statement_timeout does not re-arm the running
-- statement's timer (checked on prod), so the cron's timeout is the one that
-- applies. A slow enrollment now fails only its own job.

do $patch$
declare
  v_def text := pg_get_functiondef('public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure);
  v_from text := 'if not p_dry_run and not v_enroll then';
  v_to text := 'if not p_dry_run and not v_enroll and coalesce(current_setting(''app.event_gap_enroll'', true), '''') = ''on'' then';
begin
  if position(v_to in v_def) > 0 then
    raise notice 'claim_event_gaps: already decoupled';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'claim_event_gaps: anchor % does not occur exactly once', v_from;
  end if;
  execute replace(v_def, v_from, v_to);
end
$patch$;

create or replace function public.run_event_gap_enrollment(p_lane text)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $$
declare v_at timestamptz;
begin
  if p_lane not in ('content', 'image') then
    raise exception 'invalid lane %', p_lane using errcode = '22023';
  end if;
  perform set_config('app.event_gap_enroll', 'on', true);
  perform 1 from public.claim_event_gaps(p_lane, gen_random_uuid(), 0, null, false);
  perform set_config('app.event_gap_enroll', '', true);
  select enrolled_at into v_at from public.event_gap_enrollment_state where lane = p_lane;
  return v_at;
end
$$;
revoke all on function public.run_event_gap_enrollment(text) from public, anon, authenticated;
grant execute on function public.run_event_gap_enrollment(text) to service_role;

-- Every 15 minutes; the 30-minute throttle inside makes every other one a no-op.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
select v.name, v.slug,
       jsonb_build_object('type', 'cron', 'command', v.cmd, 'jobname', v.slug),
       true, '{"type":"schedule"}'::jsonb, v.sched, '[]'::jsonb, 'system', v.descr, 3
from (values
  ('Event image gaps: enroll', 'event_gap_enrollment_image', '4,19,34,49 * * * *',
   'SET statement_timeout=''170s''; select public.run_event_gap_enrollment(''image'')',
   'Adds events with missing or broken artwork to the event image work list. Claims no longer enroll.'),
  ('Event content gaps: enroll', 'event_gap_enrollment_content', '11,26,41,56 * * * *',
   'SET statement_timeout=''170s''; select public.run_event_gap_enrollment(''content'')',
   'Adds events with missing content fields to the event content work list. Claims no longer enroll.')
) as v(name, slug, sched, cmd, descr)
on conflict (slug) do nothing;

do $cron$
declare r record;
begin
  for r in select slug, schedule, action->>'command' cmd from public.admin_automations
            where slug in ('event_gap_enrollment_image', 'event_gap_enrollment_content') loop
    if not exists (select 1 from cron.job where jobname = r.slug) then
      perform cron.schedule(r.slug, r.schedule, r.cmd);
    end if;
  end loop;
end
$cron$;

do $verify$
declare v_def text := regexp_replace(pg_get_functiondef('public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('current_setting(''app.event_gap_enroll'', true)' in v_def) = 0 then
    raise exception 'event gap enrollment: claim still enrolls on every call';
  end if;
  if position('v_enroll := p_event_ids is not null;' in v_def) = 0 then
    raise exception 'event gap enrollment: explicit ids no longer enroll';
  end if;
  if (select count(*) from cron.job where jobname in ('event_gap_enrollment_image', 'event_gap_enrollment_content') and active) <> 2 then
    raise exception 'event gap enrollment: crons missing';
  end if;
  if has_function_privilege('anon', 'public.run_event_gap_enrollment(text)', 'execute') then
    raise exception 'event gap enrollment: reachable by anon';
  end if;
end
$verify$;
