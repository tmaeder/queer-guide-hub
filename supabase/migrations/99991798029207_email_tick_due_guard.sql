-- Email dispatch ticks: enqueue only when there is work.
--
-- run_email_dispatch_tick (every minute) enqueued one runtime job per
-- dispatcher every minute: 6,561 jobs on 2026-12-22..23, 30% of the runtime,
-- for 24 outbox rows in 7 days. 1,312 of 1,314 email-dispatch jobs found
-- nothing to send.
--
-- email_tick_due(slug) answers "would this tick do anything" with the same
-- selection the handler uses:
--   outbox            due or expired outbox rows (email_claim's predicate)
--   group mentions    email_group_mention_candidates(1)
--   trip invitations  email_trip_invitation_candidates(1)
--   journeys          a due/stale run, or a lifecycle event email_journey_enroll
--                     would enroll (its own join, copied)
--   operations        email_notice_candidates(1), an audience building or an
--                     experiment assigning
-- An unknown slug is always due.
--
-- Fallback: a dispatcher still runs unguarded once its last job is older than
-- 60 minutes (15 for email_operations, whose event/trip reminders and
-- retention steps are clock-driven and have no queue row). So a guard that is
-- narrower than its handler delays mail by at most that long; it never stops it.
--
-- The sampled success window moves from 10 to 90 minutes, so a quiet
-- dispatcher on the hourly fallback still records successes.
--
-- Rollback: restore run_email_dispatch_tick from 99991797107108 (the guard is
-- one `if` block; deleting it restores every-minute enqueue).

create or replace function public.email_tick_due(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_slug
    when 'email_outbox_dispatch' then exists (
      select 1 from public.email_outbox o
       where o.attempts < 8
         and ((o.status = 'queued' and (o.available_at <= now() or o.expires_at <= now()))
           or (o.status = 'processing' and o.leased_until < now())))
    when 'email_group_mentions' then exists (
      select 1 from public.email_group_mention_candidates(1))
    when 'email_trip_invitations' then exists (
      select 1 from public.email_trip_invitation_candidates(1))
    when 'email_journey_dispatch' then
      exists (
        select 1 from public.email_journey_runs r
          join public.email_journeys j on j.id = r.journey_id and j.status = 'active'
         where r.due_at <= now()
           and (r.status = 'waiting' or (r.status = 'processing' and r.leased_until < now())))
      or exists (
        select 1 from public.email_journeys j
          join public.email_journey_versions v on v.journey_id = j.id and v.activated_at is not null
          join public.email_lifecycle_events e
            on e.event_type = v.trigger_event and e.state = v.trigger_state
           and e.occurred_at >= v.activated_at
           and (v.deactivated_at is null or e.occurred_at < v.deactivated_at)
         where j.status = 'active'
           and public.email_journey_source_current(e.id)
           and not exists (
             select 1 from public.email_journey_runs r
              where r.journey_id = j.id
                and r.enrollment_key = case v.reentry
                  when 'once_per_account' then e.user_id::text
                  when 'once_per_source' then e.user_id::text || ':' || e.source_id::text
                  else e.id::text end))
    when 'email_operations' then
      exists (select 1 from public.email_notice_candidates(1))
      or exists (select 1 from public.email_campaign_audiences where status = 'building')
      or exists (select 1 from public.email_experiments where status = 'assigning')
    else true
  end
$$;

revoke all on function public.email_tick_due(text) from public, anon, authenticated;
grant execute on function public.email_tick_due(text) to service_role;

do $patch$
declare
  v_src text;
  a1 constant text := E'  v_pruned int;\nbegin';
  b1 constant text := E'  v_pruned int;\n  v_idle text[] := \'{}\';\nbegin';
  a2 constant text := E'     where m.slug = r.slug;\n\n    begin';
  b2 constant text := E'     where m.slug = r.slug;\n\n'
    || E'    if v_fn is not null\n'
    || E'       and not public.email_tick_due(r.slug)\n'
    || E'       and exists (select 1 from public.runtime_jobs j\n'
    || E'                    where j.dedupe_key = \'email_tick:\' || r.slug\n'
    || E'                      and j.created_at > now() - case r.slug when \'email_operations\'\n'
    || E'                            then interval \'15 minutes\' else interval \'60 minutes\' end)\n'
    || E'    then\n'
    || E'      v_idle := v_idle || r.slug;\n'
    || E'      continue;\n'
    || E'    end if;\n\n'
    || E'    begin';
  a3 constant text := E'last_job.finished_at > now() - interval \'10 minutes\'';
  b3 constant text := E'last_job.finished_at > now() - interval \'90 minutes\'';
  a4 constant text := E'\'pruned\', v_pruned);';
  b4 constant text := E'\'pruned\', v_pruned, \'idle\', v_idle);';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.run_email_dispatch_tick()'::regprocedure) into v_src;
  if position('public.email_tick_due(r.slug)' in v_src) > 0 then
    raise notice 'run_email_dispatch_tick already guarded; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_email_dispatch_tick: anchor a1 matched % times', n; end if;
  n := (length(v_src) - length(replace(v_src, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'run_email_dispatch_tick: anchor a2 matched % times', n; end if;
  n := (length(v_src) - length(replace(v_src, a3, ''))) / length(a3);
  if n <> 1 then raise exception 'run_email_dispatch_tick: anchor a3 matched % times', n; end if;
  n := (length(v_src) - length(replace(v_src, a4, ''))) / length(a4);
  if n <> 1 then raise exception 'run_email_dispatch_tick: anchor a4 matched % times', n; end if;
  execute replace(replace(replace(replace(v_src, a1, b1), a2, b2), a3, b3), a4, b4);
end
$patch$;

do $verify$
declare v_src text := (select prosrc from pg_proc where oid = 'public.run_email_dispatch_tick()'::regprocedure);
begin
  if position('public.email_tick_due(r.slug)' in v_src) = 0 then
    raise exception 'run_email_dispatch_tick was not guarded';
  end if;
  if position('interval ''90 minutes''' in v_src) = 0 then
    raise exception 'run_email_dispatch_tick sampled-success window not widened';
  end if;
  -- Every dispatcher the tick serves must be answerable (no exception).
  perform public.email_tick_due(s)
     from unnest(array['email_outbox_dispatch','email_group_mentions','email_trip_invitations',
                       'email_journey_dispatch','email_operations']) s;
  if has_function_privilege('anon', 'public.email_tick_due(text)', 'execute')
     or has_function_privilege('authenticated', 'public.email_tick_due(text)', 'execute') then
    raise exception 'email_tick_due is callable by anon/authenticated';
  end if;
end
$verify$;
