-- Umbrella automations: an AUTO-pause of a row that gates other functions must be
-- visible, because those functions report success while doing nothing.
--
-- ~29 api_private reconcile_*/retire_* functions open with
--   if exists(select 1 from public.admin_automations
--             where slug in ('review_automatic_resolution', ...) and not enabled)
--   then return jsonb_build_object('skipped','paused'); end if;
-- When review_automatic_resolution auto-paused on 2026-12-23 (one failing
-- sub-reconciler, reconcile_outxout_event_venues), every one of them stopped
-- while their own crons kept recording success. 326 classified entity-tag
-- proposals sat in the admin Tags queue for two days.
--
-- Measured at authoring time (2026-12-25), umbrellas = slugs that the gate shape
-- above references in >= 2 functions: 14. THREE were auto-paused at once:
-- review_automatic_resolution (29 fns), review_autonomy (11 fns, since
-- 2026-12-24) and review_case_reconcile (2 fns). check-pipeline-health 6b only
-- WARNS on "auto-paused and still failing", which is right for a leaf job and
-- wrong for an umbrella, whose pause silently stops every gated function.
--
-- The gates themselves are deliberately NOT patched (one sentinel instead of ~50
-- function rewrites). lifecycle_state already separates a deliberate 'paused'
-- from 'auto_paused', so only the latter is reported.
--
-- Detection is by text: a function counts as gated by slug S when its source
-- names 'S' as a literal, reads admin_automations and tests `not enabled`.
-- Over-inclusion is cheap (an extra name in the report); under-inclusion is
-- what the gate_functions_scanned / umbrellas_total controls guard.

create or replace function public.automation_umbrella_signals()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with gated as (
    select p.oid, p.proname, p.prosrc
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'api_private')
      and p.prosrc ~* 'admin_automations'
      and p.prosrc ~* 'not\s+(\w+\.)?enabled'
  ),
  umbrellas as (
    select a.slug, a.lifecycle_state, a.last_run_at,
           count(g.oid) as gated_functions,
           array_agg(g.proname order by g.proname) as functions
    from public.admin_automations a
    join gated g on position('''' || a.slug || '''' in g.prosrc) > 0
    group by a.slug, a.lifecycle_state, a.last_run_at
    having count(g.oid) >= 2
  )
  select jsonb_build_object(
    'probe_ok', true,
    'gate_functions_scanned', (select count(*) from gated),
    'umbrellas_total', (select count(*) from umbrellas),
    'auto_paused', coalesce((
      select jsonb_agg(jsonb_build_object(
               'slug', u.slug,
               'gated_functions', u.gated_functions,
               'since', u.last_run_at,
               'functions', to_jsonb(u.functions))
             order by u.gated_functions desc)
      from umbrellas u
      where u.lifecycle_state = 'auto_paused'), '[]'::jsonb)
  );
$$;

revoke all on function public.automation_umbrella_signals() from public, anon, authenticated;
grant execute on function public.automation_umbrella_signals() to service_role;

do $verify$
declare
  v jsonb := public.automation_umbrella_signals();
begin
  if not coalesce((v->>'probe_ok')::boolean, false) then
    raise exception 'automation_umbrella_signals: probe failed';
  end if;
  -- Positive control: the incident's umbrella must still be found. Soft on the
  -- exact count (corpus moves), hard on finding nothing, which would be vacuous.
  -- A schema-only replay (CI) has no admin_automations rows, so skip there.
  if exists (select 1 from public.admin_automations)
     and (v->>'umbrellas_total')::int < 1 then
    raise exception 'automation_umbrella_signals found no umbrellas: the probe matches nothing';
  end if;
  if has_function_privilege('anon', 'public.automation_umbrella_signals()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.automation_umbrella_signals()', 'EXECUTE') then
    raise exception 'automation_umbrella_signals must be service_role only';
  end if;
end
$verify$;
