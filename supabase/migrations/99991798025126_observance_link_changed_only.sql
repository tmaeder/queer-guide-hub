-- observance_link: the daily run scans only events changed in the last 2 days.
--
-- The cron called run_observance_link() with its default p_since (400 days), so every
-- night it regex-matched ~42.5k events x 13 observances against title AND description:
-- ~233 s, behind a SET statement_timeout='300s' prefix (two statements, which stalls
-- pg_cron's scheduler). Measured: the regex costs ~0.25 ms per event x observance, so
-- the 400-day window cannot fit 120 s however the plan is shaped.
--
-- A link depends only on the event's title, description, sources, start date and country
-- and on the observance's terms and dates. None of that depends on now(), so an event that
-- has not changed gets the same answer as last night. The daily run therefore passes
-- p_since => 'infinity' (the function's existing branch for "only events created or
-- updated in the last 2 days"). After editing or publishing an observance, run
-- select public.run_observance_link(); by hand for the full rescan.
--
-- Also: the candidate events are now filtered once in a materialized CTE before the
-- per-observance regex join. Inside plpgsql the generic plan re-scanned events for each of
-- the 13 observances (> 55 s even for the 2-day window; 7 s with the CTE).

do $patch$
declare
  v_def text := pg_get_functiondef('public.run_observance_link(text,timestamptz)'::regprocedure);
  v_new text;
  v_a1 text := E'  cand as (\n';
  v_b1 text := E'  ev as materialized (\n'
    '    select e.id, e.title, e.description, e.start_date, e.country_id\n'
    '    from public.events e\n'
    '    where e.duplicate_of_id is null\n'
    '      and e.start_date is not null\n'
    '      and (p_since is null or e.start_date >= p_since or e.created_at >= now() - interval ''2 days'' or e.updated_at >= now() - interval ''2 days'')\n'
    '  ),\n  cand as (\n';
  v_a2 text := E'    from public.events e\n    -- name match lives in the JOIN';
  v_b2 text := E'    from ev e\n    -- name match lives in the JOIN';
  v_a3 text := E'    where e.duplicate_of_id is null\n'
    '      and e.start_date is not null\n'
    '      and (p_since is null or e.start_date >= p_since or e.created_at >= now() - interval ''2 days'' or e.updated_at >= now() - interval ''2 days'')\n'
    '  )\n  select c.*';
  v_b3 text := E'  )\n  select c.*';
begin
  if position('ev as materialized' in v_def) > 0 then
    return;  -- already applied
  end if;
  if (length(v_def) - length(replace(v_def, v_a1, ''))) / length(v_a1) <> 1
     or (length(v_def) - length(replace(v_def, v_a2, ''))) / length(v_a2) <> 1
     or (length(v_def) - length(replace(v_def, v_a3, ''))) / length(v_a3) <> 1 then
    raise exception 'observance_link patch: an anchor does not match exactly once';
  end if;
  v_new := replace(replace(replace(v_def, v_a3, v_b3), v_a2, v_b2), v_a1, v_b1);
  execute v_new;
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_observance_link(null, ''infinity'');'::text)),
       updated_at = now()
 where slug = 'observance_link'
   and action->>'command' is distinct from 'SELECT public.run_observance_link(null, ''infinity'');';

do $cmd$
declare
  v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'observance_link';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_observance_link(null, ''infinity'');');
  end if;
end
$cmd$;

do $verify$
begin
  if position('ev as materialized' in regexp_replace(pg_get_functiondef('public.run_observance_link(text,timestamptz)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'run_observance_link was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'observance_link'
             and command <> 'SELECT public.run_observance_link(null, ''infinity'');') then
    raise exception 'observance_link cron job was not updated';
  end if;
end
$verify$;
