-- Let a bulk writer defer the per-row ingestion wake-up.
--
-- enqueue_ingestion_domain() runs on every staging UPDATE and calls
-- dispatch_ingestion_domain_queue() once per row. Each call counts the domain
-- queue and evaluates every domain's due work before it coalesces, so a
-- 80-row UPDATE through resolve_marketplace_staging_stalls() spent over 55s in
-- wake-ups and timed out (16:53 and 17:03 cron runs, 2026-12-18).
--
-- The trigger keeps writing the queue row; only the wake-up call is skipped
-- while the transaction-local app.ingestion_defer_dispatch is 'on'. A writer
-- that sets it calls dispatch once at the end. Nothing else sets it.
--
-- Patched by exact-once replacement of the live body, never restated.
set local lock_timeout = '5s';

do $patch$
declare
  v_def text := pg_get_functiondef('api_private.enqueue_ingestion_domain()'::regprocedure);
  v_old constant text := ' BEGIN PERFORM public.dispatch_ingestion_domain_queue();EXCEPTION WHEN OTHERS THEN RAISE LOG ''Ingestion wakeup deferred: %'',SQLSTATE;END;';
  v_new constant text := ' IF coalesce(current_setting(''app.ingestion_defer_dispatch'', true), '''') <> ''on'' THEN BEGIN PERFORM public.dispatch_ingestion_domain_queue();EXCEPTION WHEN OTHERS THEN RAISE LOG ''Ingestion wakeup deferred: %'',SQLSTATE;END; END IF;';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'enqueue_ingestion_domain: dispatch call not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

create or replace function api_private.resolve_marketplace_staging_stalls(p_batch integer default 300, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_by jsonb; v_commit uuid[]; v_committed int := 0;
begin
  if current_user not in ('postgres','service_role')
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') <> 'service_role' then
    raise exception 'Service actor required' using errcode = '42501';
  end if;
  if p_batch is null or p_batch not between 0 and 1000 or p_dry_run is null then raise exception 'Invalid batch'; end if;
  if exists (select 1 from public.admin_automations where slug = 'marketplace_staging_stall_resolution' and not enabled) then
    return jsonb_build_object('skipped','paused');
  end if;
  if not pg_try_advisory_xact_lock(hashtext('marketplace_staging_stall_resolution')) then
    return jsonb_build_object('skipped','already_running');
  end if;

  create temp table if not exists _mss (id uuid primary key, grp text, listing_id uuid, score numeric, before jsonb) on commit drop;
  truncate _mss;
  insert into _mss
  select s.id, g.grp, s.dedup_match_id, l.lgbti_relevance_score,
         jsonb_build_object('disposition', s.disposition, 'error_message', s.error_message,
                            'classification_result', s.classification_result)
    from public.ingestion_staging s
    cross join lateral (select api_private.marketplace_stall_group(s) grp) g
    left join public.marketplace_listings l on g.grp = 'inherit' and l.id = s.dedup_match_id
   where s.target_table = 'marketplace_listings' and s.disposition = 'pending'
     and s.ai_validation_status = 'approved' and s.review_status in ('auto','approved')
     and (s.error_message is null or s.error_message = 'relevance_needs_review')
     and g.grp is not null
   order by s.created_at, s.id
   limit p_batch
   for update of s skip locked;

  select coalesce(jsonb_object_agg(grp, n), '{}') into v_by from (select grp, count(*) n from _mss group by grp) x;
  if p_dry_run then
    return jsonb_build_object('dry_run', true, 'by_group', v_by);
  end if;

  -- The rows still reach the domain queue; only the per-row wake-up is deferred
  -- to a single call at the end.
  perform set_config('app.ingestion_defer_dispatch', 'on', true);

  update public.ingestion_staging s set
    classification_result = jsonb_build_object(
      'lgbti_relevant', true, 'lgbti_relevance_score', m.score, 'classifier', 'inherited_from_listing',
      'listing_id', m.listing_id, 'classified_at', now(),
      'lgbti_reasoning', 'Re-fetch of an active listing that already passed relevance; verdict inherited from the listing.',
      'sensitivity_flags', '[]'::jsonb, 'review_priority', 'normal', 'suggested_tags', '[]'::jsonb),
    ai_confidence_score = m.score, updated_at = now()
  from _mss m where m.id = s.id and m.grp = 'inherit';

  update public.ingestion_staging s set
    classification_result = s.classification_result || jsonb_build_object('lgbti_relevant', true,
      'resolved_by', 'marketplace_staging_stall_resolution:legacy_true', 'resolved_at', now()),
    error_message = null, updated_at = now()
  from _mss m where m.id = s.id and m.grp = 'legacy_true';

  update public.ingestion_staging s set
    disposition = 'rejected',
    error_message = case m.grp when 'retire' then 'refetch_not_committed: listing inactive or below relevance'
                               else 'relevance_negative' end,
    updated_at = now()
  from _mss m where m.id = s.id and m.grp in ('retire','negative');

  insert into public.ingestion_events(staging_id, stage, new_status, actor, payload)
  select m.id, 'stall_resolution',
         case when m.grp in ('inherit','legacy_true') then 'approved' else 'rejected' end,
         'marketplace_staging_stall_resolution',
         jsonb_build_object('policy', 'marketplace_staging_stall:v1:' || m.grp, 'listing_id', m.listing_id, 'before', m.before)
    from _mss m;

  select array_agg(id) into v_commit from _mss where grp in ('inherit','legacy_true');
  if v_commit is not null then
    perform set_config('app.ingestion_staging_ids', v_commit::text, true);
    select count(*) into v_committed from public.commit_marketplace_staging_batch(cardinality(v_commit), null);
    perform set_config('app.ingestion_staging_ids', '', true);
  end if;

  perform set_config('app.ingestion_defer_dispatch', '', true);
  begin
    perform public.dispatch_ingestion_domain_queue();
  exception when others then
    raise log 'Ingestion wakeup deferred: %', sqlstate;
  end;

  return jsonb_build_object('dry_run', false, 'by_group', v_by, 'commit_attempted', coalesce(cardinality(v_commit), 0),
                            'commit_results', v_committed);
end $fn$;

revoke all on function api_private.resolve_marketplace_staging_stalls(integer, boolean) from public, anon, authenticated;

do $verify$
declare v_def text := pg_get_functiondef('api_private.enqueue_ingestion_domain()'::regprocedure);
begin
  if position('app.ingestion_defer_dispatch' in v_def) = 0
     or position('PERFORM public.dispatch_ingestion_domain_queue()' in v_def) = 0 then
    raise exception 'P1: enqueue_ingestion_domain lost its dispatch call or its defer switch';
  end if;
  if position('INSERT INTO api_private.ingestion_domain_queue' in v_def) > position('app.ingestion_defer_dispatch' in v_def) then
    raise exception 'P1: the defer switch must not skip the queue insert';
  end if;
end $verify$;
