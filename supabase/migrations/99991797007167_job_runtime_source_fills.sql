-- Second family on the job runtime: the non-event source fills.
--
-- The 14 ev_fill_* event sources moved in 99991797004764. These are the other
-- scheduled source-* fetchers that are daily, weekly or every 10 minutes, post
-- once to one function, and upsert into ingestion_staging (so a retry is safe):
--
--   vn_fill_osm, vn_fill_gaybasel, vn_fill_restrooms   venues
--   city_fill_geonames                                 cities
--   mp_fill_etsy, mp_fill_shopify, mp_fill_ohmyfantasy  marketplace
--   cm_fill_community                                  community submissions
--   source_aids_ch, source_observance_events,          singletons
--   source_tripsit
--
-- Measured over the 14 days before this migration: of 134 runs, 21 closed
-- 'partial' (outcome unknown, 16%), and recorded durations averaged hours for
-- functions that run in about two minutes -- the same reaper-lag shape the
-- event sources had.
--
-- DELIBERATELY NOT IN THIS FAMILY: the every-minute scanners news_fill_rss,
-- festival_programme_scan and prideplaces_scan_continue (and its weekly
-- kick-off prideplaces_weekly_sync). Today pg_net fires them every minute
-- whether or not the previous call has finished, so they overlap; the runtime
-- would serialise them (one open job per automation) and record each skipped
-- minute as a 'partial' run. That is a behaviour change on the busiest ingest
-- paths and wants its own measurement, not a side effect of this one.
--
-- Three of these commands build their body with
-- jsonb_build_object('triggered_by', 'cron') instead of a jsonb literal, which
-- the first adopt function refused. It now also accepts that one shape:
-- jsonb_build_object over string literals only. The expression is evaluated
-- only after the whole of it matches a pattern admitting nothing but quoted
-- literals without quotes, commas and whitespace, so nothing else can run.
-- Any other expression is still skipped and reported.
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
    -- jsonb_build_object('k', 'v', ...) over string literals only.
    v_expr := substring(v_cmd from
      $re$body\s*:=\s*(jsonb_build_object\(\s*'[^'\\]*'\s*,\s*'[^'\\]*'(?:\s*,\s*'[^'\\]*'\s*,\s*'[^'\\]*')*\s*\))\s*,$re$);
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
      ('vn_fill_osm',              'source-osm-venue'),
      ('vn_fill_gaybasel',         'source-gaybasel'),
      ('vn_fill_restrooms',        'source-refuge-restrooms'),
      ('city_fill_geonames',       'source-geonames'),
      ('mp_fill_etsy',             'source-etsy'),
      ('mp_fill_shopify',          'source-shopify'),
      ('mp_fill_ohmyfantasy',      'source-shopify-public'),
      ('cm_fill_community',        'source-community-submissions'),
      ('source_aids_ch',           'source-aids-ch'),
      ('source_observance_events', 'source-observance-events'),
      ('source_tripsit',           'source-tripsit')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % source fill automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
  v_src text;
begin
  -- P1: every source fill on the runtime is scheduled as an enqueue, carries
  -- its rollback input, and points at a valid source function with an object body.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.slug in ('vn_fill_osm','vn_fill_gaybasel','vn_fill_restrooms','city_fill_geonames',
                   'mp_fill_etsy','mp_fill_shopify','mp_fill_ohmyfantasy','cm_fill_community',
                   'source_aids_ch','source_observance_events','source_tripsit')
    and a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or coalesce(a.action->'job'->>'function', '') !~ '^source-[a-z0-9-]+$'
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: runtime-managed source fills not in their adopted state: %', v_bad;
  end if;

  -- P2: the per-minute scanners stay on their legacy path (see the header).
  select string_agg(slug, ', ') into v_bad
  from public.admin_automations
  where slug in ('news_fill_rss','festival_programme_scan',
                 'prideplaces_scan_continue','prideplaces_weekly_sync')
    and action ? 'job';
  if v_bad is not null then
    raise exception 'P2 failed: per-minute scanners moved onto the runtime: %', v_bad;
  end if;

  -- P3: the expression arm evaluates only a matched literal expression.
  v_src := regexp_replace(
    pg_get_functiondef('public.job_runtime_adopt_invoke_automation(text,text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  if position('if v_expr is not null then' in v_src) = 0
     or position('execute ''select ('' || v_expr || '')::text'' into v_body' in v_src) = 0 then
    raise exception 'P3 failed: adopt function no longer guards the expression arm';
  end if;
end
$verify$;
