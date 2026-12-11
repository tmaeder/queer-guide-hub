-- Next family on the job runtime: the ingestion stage drains.
--
--   news_drain_validate         pipeline-validate         hourly
--   news_drain_dedup            pipeline-deduplicate      hourly
--   city_drain_normalize        pipeline-normalize        hourly
--   city_drain_validate         pipeline-validate         hourly
--   city_drain_dedup            pipeline-deduplicate      hourly
--   mp_drain_quality            pipeline-quality-score    hourly
--   mp_drain_relevance_backlog  marketplace-relevance     every 15 minutes
--   mp_drain_relevance_fresh    marketplace-relevance     three times an hour
--   pipeline_dlq_consumer       pipeline-dlq-consumer     every 15 minutes
--   pipeline_geo_validate       pipeline-geo-validate     daily
--
-- Measured 2026-12-08..11: 1,227 runs, and 1,225 of them posted. All seven
-- functions gate on requireInternalOrAdmin, which accepts the internal secret
-- job-runner sends.
--
-- THE GATE MOVES, IT IS NOT DROPPED. Eight of the ten are backstops: their
-- command wraps the post in a DO block that posts only while
-- ingestion_domain_backstop_allowed('<domain>') (news, marketplace) or
-- city_ingestion_backstop_allowed() is true, i.e. while no per-domain queue
-- lease is live and that domain's queue automation is disabled. The generic
-- adopt function refuses these (the body sits inside doubled quotes), and
-- adopting them without the gate would run the drain beside the queue that
-- owns it. So each gets a body_fn: job_body_backstop_<domain>() returns '{}'
-- while its backstop is open and NULL while it is closed, and on NULL
-- job_enqueue_automation writes no job and no run row, exactly as the old DO
-- block issued no request. The gate is evaluated when the job is enqueued,
-- the same moment the cron used to evaluate it.
--
-- The two ungated ones (pipeline_dlq_consumer, pipeline_geo_validate) go
-- through job_runtime_adopt_invoke_automation unchanged.
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>');

create or replace function public.job_body_backstop_news()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select case when public.ingestion_domain_backstop_allowed('news') then '{}'::jsonb end
$$;

create or replace function public.job_body_backstop_marketplace()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select case when public.ingestion_domain_backstop_allowed('marketplace') then '{}'::jsonb end
$$;

create or replace function public.job_body_backstop_city()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select case when public.city_ingestion_backstop_allowed() then '{}'::jsonb end
$$;

revoke all on function public.job_body_backstop_news() from public, anon, authenticated;
revoke all on function public.job_body_backstop_marketplace() from public, anon, authenticated;
revoke all on function public.job_body_backstop_city() from public, anon, authenticated;
grant execute on function public.job_body_backstop_news() to service_role;
grant execute on function public.job_body_backstop_marketplace() to service_role;
grant execute on function public.job_body_backstop_city() to service_role;

-- Gated drains: adopt only while the live command is still the gated single
-- post described above. Body and timeout come from that command.
do $adopt_gated$
declare
  r       record;
  a       record;
  v_cmd   text;
  v_body  text;
  v_tmo   text;
  v_new   text;
  v_jobid bigint;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('news_drain_validate',        'pipeline-validate',      'job_body_backstop_news',        'ingestion_domain_backstop_allowed(''news'')'),
      ('news_drain_dedup',           'pipeline-deduplicate',   'job_body_backstop_news',        'ingestion_domain_backstop_allowed(''news'')'),
      ('city_drain_normalize',       'pipeline-normalize',     'job_body_backstop_city',        'city_ingestion_backstop_allowed()'),
      ('city_drain_validate',        'pipeline-validate',      'job_body_backstop_city',        'city_ingestion_backstop_allowed()'),
      ('city_drain_dedup',           'pipeline-deduplicate',   'job_body_backstop_city',        'city_ingestion_backstop_allowed()'),
      ('mp_drain_quality',           'pipeline-quality-score', 'job_body_backstop_marketplace', 'ingestion_domain_backstop_allowed(''marketplace'')'),
      ('mp_drain_relevance_backlog', 'marketplace-relevance',  'job_body_backstop_marketplace', 'ingestion_domain_backstop_allowed(''marketplace'')'),
      ('mp_drain_relevance_fresh',   'marketplace-relevance',  'job_body_backstop_marketplace', 'ingestion_domain_backstop_allowed(''marketplace'')')
    ) as t(slug, fn, body_fn, gate)
  loop
    select id, slug, action into a from public.admin_automations where slug = r.slug;
    if a.id is null then
      raise notice '%: no registry row', r.slug;
      continue;
    end if;
    if a.action ? 'job' then
      raise notice '%: already on the job runtime', r.slug;
      continue;
    end if;

    v_cmd := coalesce(a.action->>'command', '');
    if position('/functions/v1/' || r.fn || '''' in v_cmd) = 0
       or position(r.gate in v_cmd) = 0
       or (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
      raise notice '%: command is not the expected gated post to %; not adopted', r.slug, r.fn;
      continue;
    end if;

    -- Inside EXECUTE '...' the body literal is written with doubled quotes.
    v_body := substring(v_cmd from $re$body\s*:=\s*''(\{[^']*\})''::jsonb$re$);
    v_tmo  := substring(v_cmd from $re$timeout_milliseconds\s*:=\s*([0-9]+)$re$);
    if v_body is null then
      raise notice '%: body is not a literal jsonb; not adopted', r.slug;
      continue;
    end if;
    begin
      perform v_body::jsonb;
    exception when others then
      raise notice '%: body does not parse; not adopted', r.slug;
      continue;
    end;

    v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';
    update public.admin_automations
    set action = action || jsonb_build_object(
          'legacy_command', v_cmd,
          'command', v_new,
          'job', jsonb_build_object(
            'kind', 'invoke_function',
            'function', r.fn,
            'body', v_body::jsonb,
            'body_fn', r.body_fn,
            'timeout_ms', coalesce(v_tmo::integer, 120000)))
    where id = a.id;

    select jobid into v_jobid from cron.job
    where jobname = coalesce(a.action->>'jobname', a.slug);
    if v_jobid is not null then
      perform cron.alter_job(v_jobid, command => v_new);
    end if;
    v_adopted := v_adopted + 1;
  end loop;
  raise notice 'job runtime adopted % gated stage drain(s)', v_adopted;
end
$adopt_gated$;

do $adopt$
declare
  r record;
  v_out text;
begin
  for r in
    select * from (values
      ('pipeline_dlq_consumer', 'pipeline-dlq-consumer'),
      ('pipeline_geo_validate', 'pipeline-geo-validate')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
  end loop;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: every adopted row is scheduled as an enqueue, keeps its rollback input
  -- and points at its function with an object body.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('news_drain_validate',        'pipeline-validate'),
      ('news_drain_dedup',           'pipeline-deduplicate'),
      ('city_drain_normalize',       'pipeline-normalize'),
      ('city_drain_validate',        'pipeline-validate'),
      ('city_drain_dedup',           'pipeline-deduplicate'),
      ('mp_drain_quality',           'pipeline-quality-score'),
      ('mp_drain_relevance_backlog', 'marketplace-relevance'),
      ('mp_drain_relevance_fresh',   'marketplace-relevance'),
      ('pipeline_dlq_consumer',      'pipeline-dlq-consumer'),
      ('pipeline_geo_validate',      'pipeline-geo-validate')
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
    raise exception 'P1 failed: stage drains not in their adopted state: %', v_bad;
  end if;

  -- P2: an adopted backstop keeps its gate. A gated drain on the runtime
  -- without its body_fn would run beside the queue that owns its domain.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('news_drain_validate',        'job_body_backstop_news'),
      ('news_drain_dedup',           'job_body_backstop_news'),
      ('city_drain_normalize',       'job_body_backstop_city'),
      ('city_drain_validate',        'job_body_backstop_city'),
      ('city_drain_dedup',           'job_body_backstop_city'),
      ('mp_drain_quality',           'job_body_backstop_marketplace'),
      ('mp_drain_relevance_backlog', 'job_body_backstop_marketplace'),
      ('mp_drain_relevance_fresh',   'job_body_backstop_marketplace')
    ) as t(slug, body_fn) on t.slug = a.slug
  where a.action ? 'job'
    and a.action->'job'->>'body_fn' is distinct from t.body_fn;
  if v_bad is not null then
    raise exception 'P2 failed: adopted backstops without their gate: %', v_bad;
  end if;

  -- P3: the gate functions stay private.
  if has_function_privilege('anon', 'public.job_body_backstop_news()', 'execute')
     or has_function_privilege('authenticated', 'public.job_body_backstop_news()', 'execute')
     or has_function_privilege('anon', 'public.job_body_backstop_marketplace()', 'execute')
     or has_function_privilege('authenticated', 'public.job_body_backstop_marketplace()', 'execute')
     or has_function_privilege('anon', 'public.job_body_backstop_city()', 'execute')
     or has_function_privilege('authenticated', 'public.job_body_backstop_city()', 'execute') then
    raise exception 'P3 failed: a job_body_backstop_* function is executable by anon or authenticated';
  end if;
end
$verify$;
