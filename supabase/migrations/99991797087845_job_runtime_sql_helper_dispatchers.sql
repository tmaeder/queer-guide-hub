-- Four automations whose cron calls a SQL helper that posts to an edge function
-- once, moved onto the job runtime. A search for net.http_post in cron commands
-- misses these, because the post is inside the helper.
--
--   marketplace_tag_backfill    run_marketplace_tag_backfill()          -> marketplace-tag-backfill  daily 04:45
--   marketplace_tag_llm         run_marketplace_tag_llm()               -> marketplace-tag-backfill  Sundays 05:00
--   social_card_refresh         run_social_card_refresh()               -> social-card-refresh       daily 04:40
--   marketplace_image_optimize  dispatch_marketplace_image_optimizer()  -> optimize-images-batch     every 2 minutes
--
-- What the helpers hid:
--   * run_marketplace_tag_backfill and run_marketplace_tag_llm write
--     last_run_status = 'success' themselves right after queueing the request,
--     whatever the function answers. The 04:45 call on 2026-12-12 ended in a
--     statement timeout; 99991797087844 (the migration before this one) fixes
--     marketplace_due_for_tagging, which is what timed out.
--   * social-card-refresh answered the 2026-12-12 cron call with a 401 in 86ms:
--     the helper sends only x-internal-secret and no Authorization header. On
--     the runtime the call carries both, so social cards are refreshed again.
--   * dispatch_marketplace_image_optimizer posts only while marketplace images
--     wait for optimisation. That check becomes
--     job_body_marketplace_image_optimize(), which returns NULL when nothing
--     waits, and then nothing is enqueued. 24 of 24 calls answered 200 in the
--     24h before.
--
-- Each move is refused unless the cron command calls the expected helper and
-- the helper posts once, to the expected function, with the expected body
-- values. The helpers stay in place, unused; job_runtime_revert_automation
-- points the cron back at them.
--
-- Still on cron, because they do not make one call per firing:
-- welcome_email_dispatch (one post per user, up to 20), i18n_translation_dispatch
-- and ingestion_queue_dispatch (their own wake loops and reapers), outxout_tick
-- (state changes on every tick before it posts) and username_claim_reminders
-- (its deadline, 2026-08-11, has passed, so it posts nothing).
--
-- ROLLBACK, per slug: select public.job_runtime_revert_automation('<slug>');

create or replace function public.job_body_marketplace_image_optimize()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (
    select 1 from public.image_assets ia
    where ia.status = 'active' and ia.optimization_status = 'pending'
      and exists (select 1 from public.image_asset_links ial
                  where ial.asset_id = ia.id and ial.entity_type = 'marketplace_listing'))
  then '{}'::jsonb end
$$;
revoke all on function public.job_body_marketplace_image_optimize() from public, anon, authenticated;
grant execute on function public.job_body_marketplace_image_optimize() to service_role;

do $adopt$
declare
  r       record;
  a       record;
  v_cmd   text;
  v_helper text;
  v_new   text;
  v_jobid bigint;
  v_spec  jsonb;
begin
  for r in
    select * from (values
      ('marketplace_tag_backfill', 'marketplace-tag-backfill', 'run_marketplace_tag_backfill',
       'public.run_marketplace_tag_backfill(boolean)',
       '{"sources":["extract"],"batch_limit":150}'::jsonb, null::text, 120000,
       array['"sources":["extract"]', '"batch_limit":150']),
      ('marketplace_tag_llm', 'marketplace-tag-backfill', 'run_marketplace_tag_llm',
       'public.run_marketplace_tag_llm(boolean)',
       '{"sources":["extract","llm"],"batch_limit":20}'::jsonb, null, 240000,
       array['"sources":["extract","llm"]', '"batch_limit":20']),
      ('social_card_refresh', 'social-card-refresh', 'run_social_card_refresh',
       'public.run_social_card_refresh()',
       '{"mode":"both","batch":40}'::jsonb, null, 120000,
       array['''mode'',''both''', '''batch'',40']),
      ('marketplace_image_optimize', 'optimize-images-batch', 'dispatch_marketplace_image_optimizer',
       'public.dispatch_marketplace_image_optimizer()',
       '{"batch_size":30,"entity_type":"marketplace_listing"}'::jsonb,
       'job_body_marketplace_image_optimize', 120000,
       array['"batch_size":30', '"entity_type":"marketplace_listing"'])
    ) as t(slug, fn, helper, helper_sig, body, body_fn, timeout_ms, needles)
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
    if v_cmd !~* ('\mpublic\.' || r.helper || '\s*\(') then
      raise notice '%: cron does not call %; not adopted', r.slug, r.helper;
      continue;
    end if;
    v_helper := coalesce(regexp_replace(pg_get_functiondef(to_regprocedure(r.helper_sig)), '--[^' || chr(10) || ']*', '', 'g'), '');
    if position('/functions/v1/' || r.fn || '''' in v_helper) = 0
       or exists (select 1 from unnest(r.needles) n where position(n in v_helper) = 0)
       or (length(v_helper) - length(replace(lower(v_helper), 'http_post', ''))) / length('http_post') <> 1 then
      raise notice '%: % is not the expected single post; not adopted', r.slug, r.helper;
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
      ('marketplace_tag_backfill',   'marketplace-tag-backfill',  'run_marketplace_tag_backfill'),
      ('marketplace_tag_llm',        'marketplace-tag-backfill',  'run_marketplace_tag_llm'),
      ('social_card_refresh',        'social-card-refresh',       'run_social_card_refresh'),
      ('marketplace_image_optimize', 'optimize-images-batch',     'dispatch_marketplace_image_optimizer')
    ) as t(slug, fn, helper) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or position(t.helper in coalesce(a.action->>'legacy_command', '')) = 0
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: helper dispatchers not in their adopted state: %', v_bad;
  end if;

  -- P2: the image optimiser keeps its gate, so it never enqueues while no
  -- marketplace image waits.
  if exists (
    select 1 from public.admin_automations
    where slug = 'marketplace_image_optimize' and action ? 'job'
      and action->'job'->>'body_fn' is distinct from 'job_body_marketplace_image_optimize'
  ) then
    raise exception 'P2 failed: marketplace_image_optimize lost its pending-images gate';
  end if;

  -- P3: marketplace tagging only moves together with its timeout fix.
  if exists (select 1 from public.admin_automations
             where slug in ('marketplace_tag_backfill', 'marketplace_tag_llm') and action ? 'job') then
    if position('get diagnostics v_got = row_count'
                in coalesce(regexp_replace(pg_get_functiondef(to_regprocedure('public.marketplace_due_for_tagging(integer)')), '--[^' || chr(10) || ']*', '', 'g'), '')) = 0 then
      raise exception 'P3 failed: marketplace tagging adopted without the tiered marketplace_due_for_tagging';
    end if;
  end if;
end
$verify$;
