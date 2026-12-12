-- The last edge automations that post straight from cron, onto the job runtime.
--
--   marketplace_translate_titles  marketplace-translate   :07/:27/:47
--   queer_image_backfill          queer-imagery-backfill  hourly :25 (cities)
--   news_keyword_alerts_daily     news-keyword-alerts     daily 07:00
--   news_keyword_alerts_weekly    news-keyword-alerts     Mondays 08:00
--
-- The first two were left out of 99991797064091 because their own queries hit
-- the statement timeout, which on the runtime would count as failures and
-- auto-pause them. 99991797087842 (the migration before this one) removes both
-- timeouts. The news keyword alerts were left out because the function accepted
-- only its own webhook secret; it now also accepts the internal secret the
-- runner sends. The function is a stub that returns processed: 0 (newsletter
-- delivery is unavailable), so moving it only makes its run rows honest.
--
-- Like the rest of that family, the registry rows are action.type 'edge' with
-- no action.command; the call lives only in cron.job. marketplace-translate's
-- body ends the post with no trailing argument, which the generic adopt function
-- does not match, so all four are hand-adopted from the live cron command,
-- refused unless it is the expected single post with the expected body values.
--
-- Timeouts: marketplace-translate stops itself after 110s (plus one 40s model
-- call), so 180s; the others keep their cron timeouts.
--
-- After this, the only automation that posts from cron is job_runtime_tick.
--
-- ROLLBACK, per slug: select public.job_runtime_revert_automation('<slug>');

do $adopt$
declare
  r       record;
  a       record;
  v_cmd   text;
  v_new   text;
  v_jobid bigint;
begin
  for r in
    select * from (values
      ('marketplace_translate_titles', 'marketplace-translate',
       '{"limit":250,"source_type":"ohmyfantasy"}'::jsonb, 180000,
       array['''limit'',250', '''source_type'',''ohmyfantasy''']),
      ('queer_image_backfill', 'queer-imagery-backfill',
       '{"entity_type":"city","batch_size":30}'::jsonb, 150000,
       array['"entity_type":"city"', '"batch_size":30']),
      ('news_keyword_alerts_daily', 'news-keyword-alerts',
       '{"frequency":"daily"}'::jsonb, 55000,
       array['"frequency":"daily"']),
      ('news_keyword_alerts_weekly', 'news-keyword-alerts',
       '{"frequency":"weekly"}'::jsonb, 55000,
       array['"frequency":"weekly"'])
    ) as t(slug, fn, body, timeout_ms, needles)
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
    v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';

    update public.admin_automations
    set action = action || jsonb_build_object(
          'legacy_command', v_cmd,
          'command', v_new,
          'job', jsonb_build_object(
            'kind', 'invoke_function',
            'function', r.fn,
            'body', r.body,
            'timeout_ms', r.timeout_ms))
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
      ('marketplace_translate_titles', 'marketplace-translate'),
      ('queer_image_backfill',         'queer-imagery-backfill'),
      ('news_keyword_alerts_daily',    'news-keyword-alerts'),
      ('news_keyword_alerts_weekly',   'news-keyword-alerts')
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
    raise exception 'P1 failed: last edge automations not in their adopted state: %', v_bad;
  end if;

  -- P2: the city image run only moves together with its timeout fix.
  if exists (select 1 from public.admin_automations where slug = 'queer_image_backfill' and action ? 'job') then
    if position('LEFT JOIN LATERAL (SELECT true AS has FROM venues v'
                in regexp_replace(pg_get_functiondef(to_regprocedure('public.entities_due_for_queer_image(text,integer)')), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
      raise exception 'P2 failed: queer_image_backfill adopted without the per-city query fix';
    end if;
  end if;
end
$verify$;
