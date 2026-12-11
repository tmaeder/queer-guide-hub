-- Next family on the job runtime: content repair workers.
--
--   event_description_editorial  event-description-cleanup  every 2 minutes
--   event_description_pending    event-description-cleanup  every 5 minutes
--   entity_location_completion   complete-entity-location   every 5 minutes
--   geo_address_drain            backfill-venue-cities      every 5 minutes
--   venue_geocode_reverse        backfill-venue-cities      every 5 minutes
--   venue_geocode_forward        backfill-venue-cities      every 15 minutes
--
-- Measured 2026-12-08..11: 5,904 runs. 41 errors, all real HTTP 500s from the
-- functions themselves (event_description_pending 28, venue_geocode_forward 8,
-- event_description_editorial 5); 93 partials, all pg_cron startup timeouts.
-- The runtime changes neither: it records each outcome from the function's own
-- answer instead of from the pg_net reaper.
--
-- The adopt function only evaluated jsonb_build_object(...) bodies whose values
-- were all quoted strings, so five of these six (batch_size 20, source_repair
-- true) would have been skipped. It now also accepts number, boolean and null
-- literals. Keys stay string literals, and anything else in a value position
-- (concatenation, a subselect, a function call, a cast) still fails the match,
-- so only literals are ever evaluated.
--
-- Auth: event-description-cleanup gates on requireInternalOrAdmin.
-- complete-entity-location and backfill-venue-cities gate on the webhook
-- secret OR requireAdmin, and both read requireAdmin's result as a boolean.
-- requireAdmin RETURNS a 401/403 Response instead of throwing, and a Response is
-- truthy, so both functions admitted any caller. Fixed in the same change;
-- requireAdmin accepts the internal secret job-runner sends.
--
-- Not adopted: organisation_description_pending/_editorial. Production runs an
-- organisation-description-cleanup function with no source in this repository,
-- so its auth cannot be checked.
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>');

create or replace function public.job_runtime_adopt_invoke_automation(
  p_slug     text,
  p_function text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_cmd    text;
  v_body   text;
  v_expr   text;
  v_tmo    text;
  v_new    text;
  v_jobid  bigint;
begin
  if p_function !~ '^[a-z0-9][a-z0-9-]{1,62}$' then
    raise exception 'bad function name %', p_function using errcode = '22023';
  end if;

  select id, slug, action into a from public.admin_automations where slug = p_slug;
  if a.id is null then return 'skipped: no registry row'; end if;
  if a.action ? 'job' then return 'skipped: already on the job runtime'; end if;

  v_cmd := a.action->>'command';
  if v_cmd is null
     or position('/functions/v1/' || p_function || '''' in v_cmd) = 0 then
    return 'skipped: command does not post to ' || p_function;
  end if;
  -- Exactly one post: a command posting twice is not one job.
  if (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
    return 'skipped: command does not post exactly once';
  end if;

  v_body := substring(v_cmd from $re$body\s*:=\s*'(\{[^']*\})'::jsonb$re$);
  if v_body is null then
    -- jsonb_build_object('k', v, ...): keys are string literals, values are
    -- string, number, boolean or null literals. Nothing else is evaluated.
    v_expr := substring(v_cmd from
      $re$body\s*:=\s*(jsonb_build_object\(\s*'[^'\\]*'\s*,\s*(?:'[^'\\]*'|-?[0-9]+(?:\.[0-9]+)?|true|false|null)(?:\s*,\s*'[^'\\]*'\s*,\s*(?:'[^'\\]*'|-?[0-9]+(?:\.[0-9]+)?|true|false|null))*\s*\))\s*,$re$);
    if v_expr is not null then
      execute 'select (' || v_expr || ')::text' into v_body;
    end if;
  end if;
  v_tmo  := substring(v_cmd from $re$timeout_milliseconds\s*:=\s*([0-9]+)$re$);
  if v_body is null then return 'skipped: body is not a literal jsonb'; end if;
  begin
    perform v_body::jsonb;
  exception when others then
    return 'skipped: body does not parse';
  end;

  v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';

  update public.admin_automations
  set action = action
        || jsonb_build_object(
             'legacy_command', v_cmd,
             'command', v_new,
             'job', jsonb_build_object(
               'kind', 'invoke_function',
               'function', p_function,
               'body', v_body::jsonb,
               'timeout_ms', coalesce(v_tmo::integer, 120000)))
  where id = a.id;

  select jobid into v_jobid from cron.job
  where jobname = coalesce(a.action->>'jobname', a.slug);
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => v_new);
  end if;

  return 'adopted';
end;
$$;

revoke all on function public.job_runtime_adopt_invoke_automation(text, text) from public, anon, authenticated;
grant execute on function public.job_runtime_adopt_invoke_automation(text, text) to service_role;

do $adopt$
declare
  r record;
  v_out text;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('event_description_editorial', 'event-description-cleanup'),
      ('event_description_pending',   'event-description-cleanup'),
      ('entity_location_completion',  'complete-entity-location'),
      ('geo_address_drain',           'backfill-venue-cities'),
      ('venue_geocode_reverse',       'backfill-venue-cities'),
      ('venue_geocode_forward',       'backfill-venue-cities')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % content repair automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
  v_src text;
begin
  -- P1: every adopted row is scheduled as an enqueue, keeps its rollback input
  -- and points at its function with an object body.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('event_description_editorial', 'event-description-cleanup'),
      ('event_description_pending',   'event-description-cleanup'),
      ('entity_location_completion',  'complete-entity-location'),
      ('geo_address_drain',           'backfill-venue-cities'),
      ('venue_geocode_reverse',       'backfill-venue-cities'),
      ('venue_geocode_forward',       'backfill-venue-cities')
    ) as t(slug, fn) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: content repair automations not in their adopted state: %', v_bad;
  end if;

  -- P2: a number literal keeps its type in the stored body. A body that turned
  -- batch_size into the string '20' would reach the function as text.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.slug in ('event_description_editorial','event_description_pending','geo_address_drain',
                   'venue_geocode_reverse','venue_geocode_forward')
    and a.action ? 'job'
    and jsonb_typeof(a.action->'job'->'body'->'batch_size') is distinct from 'number';
  if v_bad is not null then
    raise exception 'P2 failed: batch_size is not a number in: %', v_bad;
  end if;

  -- P3: the expression arm still evaluates only a matched literal expression,
  -- and the value alternation admits nothing beyond literals.
  v_src := regexp_replace(
    pg_get_functiondef('public.job_runtime_adopt_invoke_automation(text,text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  if position('if v_expr is not null then' in v_src) = 0
     or position('execute ''select ('' || v_expr || '')::text'' into v_body' in v_src) = 0
     or position($p$(?:'[^'\\]*'|-?[0-9]+(?:\.[0-9]+)?|true|false|null)$p$ in v_src) = 0 then
    raise exception 'P3 failed: adopt function no longer guards the expression arm';
  end if;
end
$verify$;
