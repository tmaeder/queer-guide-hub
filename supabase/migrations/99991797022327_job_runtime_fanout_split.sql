-- Next family on the job runtime: the two fan-out commands, split.
--
-- A runtime job is one call to one function. Two automations post several
-- times per firing, so the adopt function refuses them. Each part becomes its
-- own registry row and its own job:
--
--   news_orphan_reclaim (every 15 min) posted to two functions at once:
--     news_orphan_reclaim   keeps  pipeline-enrich-news      {"batch_size":20,"concurrency":4}   60 s
--     news_quality_reclaim  (new)  pipeline-quality-enhance  {"batch_size":24,"concurrency":6}  170 s
--   classify_new_content (daily 04:26) posted to backfill-llm-enrich once per
--   row of unnest(ARRAY['venues','events','personalities','marketplace']):
--     classify_new_content                keeps  {"target":"venues","batch_size":10}
--     classify_new_content_events         (new)  {"target":"events","batch_size":10}
--     classify_new_content_personalities  (new)  {"target":"personalities","batch_size":10}
--     classify_new_content_marketplace    (new)  {"target":"marketplace","batch_size":10}
--
-- Each new row keeps its parent's schedule, so every call still fires at the
-- moment it did. The two news calls were never ordered (both posted in one
-- statement), so splitting them removes no ordering.
--
-- Measured since 2026-12-08: news_orphan_reclaim 371 runs, classify 4 runs,
-- none partial or error. Each part now reports its own outcome; until now one
-- run row stood for two or four requests.
--
-- Auth: pipeline-enrich-news (through serveEnrichment) and
-- pipeline-quality-enhance gate on requireInternalOrAdmin. backfill-llm-enrich
-- took only its webhook secret; it now also takes requireInternalOrAdmin, in
-- the same change, as personality-extract-from-bio did.
--
-- Each original row is adopted only while its live command is still the
-- fan-out described above; otherwise nothing in this file changes anything.
--
-- ROLLBACK: select public.job_runtime_revert_automation('news_orphan_reclaim')
--   (restores the two-post command) AND set enabled = false on
--   news_quality_reclaim; likewise revert classify_new_content and disable the
--   three classify_new_content_* rows. Reverting only the parent would make
--   the split-off calls run twice.

do $split$
declare
  a        record;
  v_cmd    text;
  v_jobid  bigint;
  v_new    text;
  r        record;
begin
  ---------------------------------------------------------------------------
  -- news_orphan_reclaim
  ---------------------------------------------------------------------------
  select id, slug, action, enabled, schedule into a
  from public.admin_automations where slug = 'news_orphan_reclaim';
  if a.id is null then
    raise notice 'news_orphan_reclaim: no registry row';
  elsif a.action ? 'job' then
    raise notice 'news_orphan_reclaim: already on the job runtime';
  else
    v_cmd := coalesce(a.action->>'command', '');
    if position('/functions/v1/pipeline-enrich-news''' in v_cmd) = 0
       or position('/functions/v1/pipeline-quality-enhance''' in v_cmd) = 0
       or position('{"batch_size":20,"concurrency":4}' in v_cmd) = 0
       or position('{"batch_size":24,"concurrency":6}' in v_cmd) = 0
       or (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 2 then
      raise notice 'news_orphan_reclaim: command is not the expected two-post fan-out; not split';
    else
      insert into public.admin_automations
        (slug, name, description, managed_by, enabled, trigger, schedule, action)
      values (
        'news_quality_reclaim', 'news_quality_reclaim',
        'Every 15 minutes: quality-check up to 24 enriched news rows. Split from news_orphan_reclaim, which posted this call beside the enrichment one.',
        'system', a.enabled, '{"type":"schedule"}'::jsonb, a.schedule,
        jsonb_build_object(
          'type', 'cron',
          'jobname', 'news_quality_reclaim',
          'command', 'select public.job_enqueue_automation(''news_quality_reclaim'')',
          'job', jsonb_build_object(
            'kind', 'invoke_function',
            'function', 'pipeline-quality-enhance',
            'body', '{"batch_size":24,"concurrency":6}'::jsonb,
            'timeout_ms', 170000)))
      on conflict (slug) do nothing;

      v_new := 'select public.job_enqueue_automation(''news_orphan_reclaim'')';
      update public.admin_automations
      set action = action || jsonb_build_object(
            'legacy_command', v_cmd,
            'command', v_new,
            'job', jsonb_build_object(
              'kind', 'invoke_function',
              'function', 'pipeline-enrich-news',
              'body', '{"batch_size":20,"concurrency":4}'::jsonb,
              'timeout_ms', 60000)),
          description = 'Every 15 minutes: recover 20 pending news enrichments. The quality check it used to post beside them is news_quality_reclaim.'
      where id = a.id;

      select jobid into v_jobid from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
      if v_jobid is not null then
        perform cron.alter_job(v_jobid, command => v_new);
      end if;
      if a.enabled and not exists (select 1 from cron.job where jobname = 'news_quality_reclaim') then
        perform cron.schedule('news_quality_reclaim', a.schedule,
                              'select public.job_enqueue_automation(''news_quality_reclaim'')');
      end if;
    end if;
  end if;

  ---------------------------------------------------------------------------
  -- classify_new_content
  ---------------------------------------------------------------------------
  select id, slug, action, enabled, schedule into a
  from public.admin_automations where slug = 'classify_new_content';
  if a.id is null then
    raise notice 'classify_new_content: no registry row';
  elsif a.action ? 'job' then
    raise notice 'classify_new_content: already on the job runtime';
  else
    v_cmd := coalesce(a.action->>'command', '');
    if position('/functions/v1/backfill-llm-enrich''' in v_cmd) = 0
       or position('unnest(ARRAY[''venues'',''events'',''personalities'',''marketplace''])' in v_cmd) = 0
       or position('''batch_size'', 10' in v_cmd) = 0
       or (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
      raise notice 'classify_new_content: command is not the expected per-table fan-out; not split';
    else
      for r in select * from (values ('events'), ('personalities'), ('marketplace')) as t(target) loop
        insert into public.admin_automations
          (slug, name, description, managed_by, enabled, trigger, schedule, action)
        values (
          'classify_new_content_' || r.target, 'classify-new-content-' || r.target,
          'Daily: LLM-classify up to 10 new ' || r.target || ' rows. Split from classify_new_content, which posted once per table.',
          'system', a.enabled, '{"type":"schedule"}'::jsonb, a.schedule,
          jsonb_build_object(
            'type', 'cron',
            'jobname', 'classify-new-content-' || r.target,
            'command', 'select public.job_enqueue_automation(' || quote_literal('classify_new_content_' || r.target) || ')',
            'job', jsonb_build_object(
              'kind', 'invoke_function',
              'function', 'backfill-llm-enrich',
              'body', jsonb_build_object('target', r.target, 'batch_size', 10),
              'timeout_ms', 120000)))
        on conflict (slug) do nothing;

        if a.enabled and not exists (select 1 from cron.job where jobname = 'classify-new-content-' || r.target) then
          perform cron.schedule('classify-new-content-' || r.target, a.schedule,
                                'select public.job_enqueue_automation(' || quote_literal('classify_new_content_' || r.target) || ')');
        end if;
      end loop;

      v_new := 'select public.job_enqueue_automation(''classify_new_content'')';
      update public.admin_automations
      set action = action || jsonb_build_object(
            'legacy_command', v_cmd,
            'command', v_new,
            'job', jsonb_build_object(
              'kind', 'invoke_function',
              'function', 'backfill-llm-enrich',
              'body', jsonb_build_object('target', 'venues', 'batch_size', 10),
              'timeout_ms', 120000)),
          description = 'Daily: LLM-classify up to 10 new venues. events, personalities and marketplace are classify_new_content_<target>.'
      where id = a.id;

      select jobid into v_jobid from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
      if v_jobid is not null then
        perform cron.alter_job(v_jobid, command => v_new);
      end if;
    end if;
  end if;
end
$split$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: every row on the runtime here is scheduled as an enqueue of itself and
  -- calls the expected function with an object body.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('news_orphan_reclaim',                'pipeline-enrich-news'),
      ('news_quality_reclaim',               'pipeline-quality-enhance'),
      ('classify_new_content',               'backfill-llm-enrich'),
      ('classify_new_content_events',        'backfill-llm-enrich'),
      ('classify_new_content_personalities', 'backfill-llm-enrich'),
      ('classify_new_content_marketplace',   'backfill-llm-enrich')
    ) as t(slug, fn) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: split fan-out rows not in their adopted state: %', v_bad;
  end if;

  -- P2: a split is all or nothing. A parent on the runtime without all of its
  -- parts would silently drop a call; a part without its parent on the
  -- runtime would make that call twice (once in the parent's legacy fan-out).
  if exists (select 1 from public.admin_automations where slug = 'news_orphan_reclaim' and action ? 'job')
     <> exists (select 1 from public.admin_automations where slug = 'news_quality_reclaim') then
    raise exception 'P2 failed: news_orphan_reclaim and news_quality_reclaim are not split together';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'classify_new_content' and action ? 'job')
     and (select count(*) from public.admin_automations
          where slug in ('classify_new_content_events','classify_new_content_personalities','classify_new_content_marketplace')) <> 3 then
    raise exception 'P2 failed: classify_new_content is on the runtime without all three of its parts';
  end if;
  if not exists (select 1 from public.admin_automations where slug = 'classify_new_content' and action ? 'job')
     and exists (select 1 from public.admin_automations
                 where slug in ('classify_new_content_events','classify_new_content_personalities','classify_new_content_marketplace')) then
    raise exception 'P2 failed: a classify_new_content part exists while the parent still fans out';
  end if;

  -- P3: the four classify jobs cover four different tables.
  if (select count(distinct a.action->'job'->'body'->>'target') from public.admin_automations a
      where a.slug like 'classify\_new\_content%' and a.action ? 'job')
     <> (select count(*) from public.admin_automations a
         where a.slug like 'classify\_new\_content%' and a.action ? 'job') then
    raise exception 'P3 failed: two classify_new_content jobs share a target';
  end if;
end
$verify$;
