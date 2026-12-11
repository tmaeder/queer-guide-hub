-- Next family on the job runtime: member messaging and social posting.
--
--   push_realtime       push-dispatcher   every 5 minutes  {"kind":"realtime"}
--   push_doc_expiry     push-dispatcher   daily            {"kind":"doc_expiry"}
--   dm_digest           dm-digest         daily
--   trip_nudges_daily   trip-nudges       daily
--   bluesky_bot_post    bluesky-bot-post  hourly
--   bluesky_mentions    bluesky-mentions  every 3 hours
--
-- Measured since 2026-12-08: 1,247 runs, none partial, 1 error (push_realtime).
--
-- These reach people, so the one property that matters beyond the others is
-- AT MOST ONCE. It holds by construction: job_claim increments attempts, an
-- expired lease is requeued only while attempts < max_attempts, job_finish
-- requeues a failure only while attempts < max_attempts, and max_attempts
-- defaults to 1, which the adopt function never overrides. So a run that is
-- lost or slow closes 'partial' and is never sent again, as a pg_net post that
-- timed out was never re-posted. P2 pins it: a later edit that gives one of
-- these jobs retries fails here instead of double-sending.
--
-- Every body is a literal, so all six go through the generic adopt function.
-- Each target's auth is checked by
-- _tests/job-runtime-targets-accept-internal-secret.test.ts.
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>');

do $adopt$
declare
  r record;
  v_out text;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('push_realtime',     'push-dispatcher'),
      ('push_doc_expiry',   'push-dispatcher'),
      ('dm_digest',         'dm-digest'),
      ('trip_nudges_daily', 'trip-nudges'),
      ('bluesky_bot_post',  'bluesky-bot-post'),
      ('bluesky_mentions',  'bluesky-mentions')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % messaging automation(s)', v_adopted;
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
      ('push_realtime',     'push-dispatcher'),
      ('push_doc_expiry',   'push-dispatcher'),
      ('dm_digest',         'dm-digest'),
      ('trip_nudges_daily', 'trip-nudges'),
      ('bluesky_bot_post',  'bluesky-bot-post'),
      ('bluesky_mentions',  'bluesky-mentions')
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
    raise exception 'P1 failed: messaging automations not in their adopted state: %', v_bad;
  end if;

  -- P2: at most once. A messaging job with retries could send twice.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.slug in ('push_realtime','push_doc_expiry','dm_digest','trip_nudges_daily',
                   'bluesky_bot_post','bluesky_mentions')
    and a.action ? 'job'
    and coalesce((a.action->'job'->>'max_attempts')::integer, 1) <> 1;
  if v_bad is not null then
    raise exception 'P2 failed: a messaging job may be retried and could send twice: %', v_bad;
  end if;

  -- P3: the two push jobs share a function and must keep their own kind.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  where a.action ? 'job'
    and ((a.slug = 'push_realtime' and a.action->'job'->'body'->>'kind' is distinct from 'realtime')
      or (a.slug = 'push_doc_expiry' and a.action->'job'->'body'->>'kind' is distinct from 'doc_expiry'));
  if v_bad is not null then
    raise exception 'P3 failed: a push job lost its kind: %', v_bad;
  end if;
end
$verify$;
