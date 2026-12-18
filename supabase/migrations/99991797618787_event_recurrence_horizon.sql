-- Recurrence horizon: projected dates of a recurring series stop being published
-- as confirmed events more than 180 days ahead.
--
-- WHY. On 2026-12-18 1,877 "upcoming" events sat more than a year ahead, out to
-- 2031, from just 35 series (weekly bingo in West Hollywood, a Thursday night in
-- Phoenix). 1,679 of them came from `queer-connect`, a source that has returned
-- HTTP 404 since 2026-11-18. They were stored `status='active'`,
-- `date_status='confirmed'`: 16% of everything the site listed as upcoming was a
-- multi-year projection nobody can verify. Bars close and nights move.
--
-- WHAT
--   1. events.status gains 'unconfirmed'. Every public read already filters
--      status='active' (useEvents, search_events) or excludes cancelled rows
--      (sitemap, child-event lists, patched in the same PR), and the search
--      indexer is patched below, so an unconfirmed row drops out of every public
--      surface without being deleted. None of the existing values fits: cancelled,
--      postponed and completed would each assert a false fact.
--   2. run_event_recurrence_horizon() hides active series rows dated beyond the
--      horizon, and re-publishes one once it comes within the horizon AND a source
--      listed it in the last 30 days. Rows from a dead source therefore stay
--      hidden. Every change is stamped in enrichment_status.recurrence_horizon, so
--      the action is reversible and auditable. Batched (each write fans out
--      through the search reindex queue); every 15 min, 150 rows at a time.
--      Measured in a rolled-back transaction on prod: 200 rows took 53 s, i.e.
--      ~265 ms per single-row events UPDATE once its triggers run, so 2,254
--      eligible rows drain in ~4 h and the job is a cheap select afterwards.

-- The constraint swap needs ACCESS EXCLUSIVE on events, held until this file
-- commits. events is rarely idle for 5 s (measured), so: bounded lock waits with
-- retries, and NO VALIDATE (a NOT VALID check still enforces every new write; a
-- validate would scan the whole table while holding the lock). Everything after
-- this block is function DDL and takes milliseconds.
do $check$
declare
  v_try int := 0;
begin
  if exists (select 1 from pg_constraint where conname = 'events_status_check'
              and conrelid = 'public.events'::regclass
              and pg_get_constraintdef(oid) like '%unconfirmed%') then
    return;
  end if;
  loop
    begin
      set local lock_timeout = '5s';
      alter table public.events drop constraint if exists events_status_check;
      alter table public.events add constraint events_status_check
        check (status = any (array['active','cancelled','postponed','completed','unconfirmed']::text[])) not valid;
      set local lock_timeout = '0';
      exit;
    exception when lock_not_available then
      v_try := v_try + 1;
      if v_try >= 60 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$check$;

-- The search indexer drops a row whose status is cancelled or completed; it must
-- drop unconfirmed too. Patched with an exactly-once anchor.
do $idx$
declare
  v_src  text := pg_get_functiondef('public.search_documents_index_events(uuid)'::regprocedure);
  v_code text := regexp_replace(pg_get_functiondef('public.search_documents_index_events(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_a    text := $a$coalesce(e.status,'active') not in ('cancelled','completed')$a$;
begin
  if position('unconfirmed' in v_code) > 0 then return; end if;
  if (length(v_src) - length(replace(v_src, v_a, ''))) / length(v_a) <> 1 then
    raise exception 'anchor not found exactly once in search_documents_index_events';
  end if;
  execute replace(v_src, v_a, $a$coalesce(e.status,'active') not in ('cancelled','completed','unconfirmed')$a$);
end
$idx$;

create or replace function public.run_event_recurrence_horizon(
  p_horizon_days integer default 180, p_batch integer default 150)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_hidden   int := 0;
  v_revealed int := 0;
begin
  with c as (
    select e.id from public.events e
     where e.status = 'active' and e.duplicate_of_id is null
       and e.series_key is not null
       and e.start_date > now() + make_interval(days => p_horizon_days)
     order by e.start_date desc
     limit greatest(1, p_batch)
     for update of e skip locked
  )
  update public.events e
     set status = 'unconfirmed',
         enrichment_status = jsonb_set(coalesce(e.enrichment_status, '{}'::jsonb), '{recurrence_horizon}',
           jsonb_build_object('at', now(), 'state', 'hidden', 'horizon_days', p_horizon_days,
                              'reason', 'series date beyond the publication horizon'), true)
    from c where e.id = c.id;
  get diagnostics v_hidden = row_count;

  with c as (
    select e.id from public.events e
     where e.status = 'unconfirmed' and e.duplicate_of_id is null
       and e.enrichment_status->'recurrence_horizon'->>'state' = 'hidden'
       and e.start_date <= now() + make_interval(days => p_horizon_days)
       and e.start_date >= now()
       and exists (select 1 from public.event_sources s
                    where s.event_id = e.id and s.last_seen_at > now() - interval '30 days')
     order by e.start_date
     limit greatest(1, p_batch)
     for update of e skip locked
  )
  update public.events e
     set status = 'active',
         enrichment_status = jsonb_set(coalesce(e.enrichment_status, '{}'::jsonb), '{recurrence_horizon}',
           jsonb_build_object('at', now(), 'state', 'revealed', 'horizon_days', p_horizon_days), true)
    from c where e.id = c.id;
  get diagnostics v_revealed = row_count;

  return jsonb_build_object('hidden', v_hidden, 'revealed', v_revealed);
end
$fn$;
revoke all on function public.run_event_recurrence_horizon(integer, integer) from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, schedule, trigger, action)
values (
  'event_recurrence_horizon',
  'Events: recurrence publication horizon',
  'Hides active series dates more than 180 days ahead (status=unconfirmed) and re-publishes them once within the horizon if a source still lists them. See 99991797618787.',
  'system', true, '7-59/15 * * * *', '{"type":"schedule"}'::jsonb,
  jsonb_build_object('type', 'cron', 'command',
    $c$SET statement_timeout='120s'; SELECT public.run_event_recurrence_horizon(180, 150);$c$))
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'event_recurrence_horizon') then
    perform cron.schedule('event_recurrence_horizon', '7-59/15 * * * *',
      (select public.admin_automation_effective_command(slug, action->>'command')
         from public.admin_automations where slug = 'event_recurrence_horizon'));
  end if;
end
$cron$;

do $verify$
begin
  if position('unconfirmed' in regexp_replace(pg_get_functiondef('public.search_documents_index_events(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: the search indexer would still publish unconfirmed events';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_status_check'
                  and pg_get_constraintdef(oid) like '%unconfirmed%') then
    raise exception 'P2 failed: events_status_check does not admit unconfirmed';
  end if;
end
$verify$;
