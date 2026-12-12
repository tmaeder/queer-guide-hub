-- Five automations that have not been running, moved onto the job runtime so
-- they run again (decided 2026-12-12). Moving them restarts their work,
-- including paid LLM calls.
--
--   venue_relevance_backfill              classify-relevance-backfill   daily 04:30
--   milestone_discovery                   milestone-discovery           Mondays 05:00
--   marketplace_categorize_weekly         marketplace-categorize        Wednesdays 02:40
--   marketplace_enrich_weekly             marketplace-enrich            Wednesdays 02:00
--   marketplace_relevance_rescore_weekly  marketplace-relevance-rescore daily 02:20
--
-- Why they were not running, measured in the edge logs:
--   venue_relevance_backfill  401 every day: the cron sends X-Webhook-Secret,
--                             the function accepts only the internal secret.
--   milestone_discovery       401 on 2026-12-07 for the same reason (its
--                             webhook secret does not match the function's).
--   the three marketplace jobs no request reached the functions on their cron
--                             days, while pg_cron recorded "succeeded".
-- The runner sends the internal secret, which all five accept
-- (requireInternalOrAdmin, after a webhook secret where they have one).
--
-- Their registry rows are action.type 'edge'/'edge_function' with no
-- action.command; the call lives only in cron.job. Three of the bodies end the
-- post without a trailing argument, which the generic adopt function does not
-- match, and the rescore body carries now(), so this is a hand adoption from the
-- live cron command, refused unless the command is the expected single post with
-- the expected body values. The rescore window moves into
-- job_body_marketplace_rescore_before(), computed at each enqueue.
--
-- Timeouts: none of the five commands set one. marketplace-categorize stops
-- itself after 50s (plus one 40s model call), marketplace-relevance-rescore
-- after 120s (plus 40s); the other three have no internal budget and get 240s.
--
-- ROLLBACK, per slug: select public.job_runtime_revert_automation('<slug>');
-- That restores the old cron call, i.e. the jobs stop running again.

create or replace function public.job_body_marketplace_rescore_before()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('rescore_before', (now() - interval '30 days')::text)
$$;
revoke all on function public.job_body_marketplace_rescore_before() from public, anon, authenticated;
grant execute on function public.job_body_marketplace_rescore_before() to service_role;

do $adopt$
declare
  r       record;
  a       record;
  v_cmd   text;
  v_new   text;
  v_jobid bigint;
  v_spec  jsonb;
begin
  for r in
    select * from (values
      ('venue_relevance_backfill', 'classify-relevance-backfill',
       '{"entity_type":"venue","batch_size":50}'::jsonb, null::text, 240000,
       array['"entity_type":"venue"', '"batch_size":50']),
      ('milestone_discovery', 'milestone-discovery',
       '{"count":8,"triggered_by":"cron"}'::jsonb, null, 240000,
       array['''count'', 8', '''triggered_by'', ''cron''']),
      ('marketplace_categorize_weekly', 'marketplace-categorize',
       '{"limit":150}'::jsonb, null, 120000,
       array['''limit'',150']),
      ('marketplace_enrich_weekly', 'marketplace-enrich',
       '{"batch_size":60}'::jsonb, null, 240000,
       array['''batch_size'',60']),
      ('marketplace_relevance_rescore_weekly', 'marketplace-relevance-rescore',
       '{"limit":150}'::jsonb, 'job_body_marketplace_rescore_before', 180000,
       array['''limit'',150', '''rescore_before''', 'interval ''30 days'''])
    ) as t(slug, fn, body, body_fn, timeout_ms, needles)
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
    select jobid, command into v_jobid, v_cmd
    from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
    v_cmd := coalesce(a.action->>'command', v_cmd, '');
    if position('/functions/v1/' || r.fn || '''' in v_cmd) = 0
       or exists (select 1 from unnest(r.needles) n where position(n in v_cmd) = 0)
       or (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
      raise notice '%: command is not the expected single dispatch; not adopted', r.slug;
      continue;
    end if;

    v_spec := jsonb_build_object(
      'kind', 'invoke_function',
      'function', r.fn,
      'body', r.body,
      'timeout_ms', r.timeout_ms);
    if r.body_fn is not null then
      v_spec := v_spec || jsonb_build_object('body_fn', r.body_fn);
    end if;
    v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';

    update public.admin_automations
    set action = action || jsonb_build_object(
          'legacy_command', v_cmd,
          'command', v_new,
          'job', v_spec)
    where id = a.id;

    if v_jobid is not null then
      perform cron.alter_job(v_jobid, command => v_new);
    end if;
    raise notice '%: adopted', r.slug;
  end loop;
end
$adopt$;

do $verify$
declare
  v_bad text;
begin
  -- P1: adopted state, scheduled as an enqueue, with the rollback input.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('venue_relevance_backfill',             'classify-relevance-backfill'),
      ('milestone_discovery',                  'milestone-discovery'),
      ('marketplace_categorize_weekly',        'marketplace-categorize'),
      ('marketplace_enrich_weekly',            'marketplace-enrich'),
      ('marketplace_relevance_rescore_weekly', 'marketplace-relevance-rescore')
    ) as t(slug, fn) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or position('/functions/v1/' || t.fn || '''' in coalesce(a.action->>'legacy_command', '')) = 0
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: revived automations not in their adopted state: %', v_bad;
  end if;

  -- P2: the rescore window is computed per enqueue, never frozen in the body.
  if exists (
    select 1 from public.admin_automations
    where slug = 'marketplace_relevance_rescore_weekly' and action ? 'job'
      and (action->'job'->'body' ? 'rescore_before'
           or action->'job'->>'body_fn' is distinct from 'job_body_marketplace_rescore_before')
  ) then
    raise exception 'P2 failed: marketplace_relevance_rescore_weekly must compute rescore_before per enqueue';
  end if;
  if (public.job_body_marketplace_rescore_before()->>'rescore_before')::timestamptz
       not between now() - interval '31 days' and now() - interval '29 days' then
    raise exception 'P2 failed: job_body_marketplace_rescore_before is not 30 days back';
  end if;
end
$verify$;
