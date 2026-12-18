-- Marketplace: re-run parked legacy relevance rows through the Jev classifier.
-- Owner decision 2026-12-18.
--
-- ~14.2k approved marketplace rows sit at relevance_needs_review with a
-- legacy_cf_validated_v2 answer of "not relevant". Nothing decides them: their
-- lgbti_relevance_score is the confidence of that answer, not relevance, and
-- the normal candidate query only takes unclassified rows. They are re-run
-- through Jev (jev-product-relevance-v1) instead, which judges the shop's own
-- public product text.
--
-- Only sources whose public text may be sent to Jev are re-run: the edge
-- function passes PUBLIC_MARKETPLACE_SOURCES (supabase/functions/_shared/
-- jev-pipeline-judgments.ts). On 2026-12-18 that list was extended by 48
-- Shopify/WooCommerce shops (each catalog answered without credentials) and 9
-- crawled shops (public product pages, text checked), covering ~12.8k of the
-- rows. Held back: Pro-Fun (garbled encoding), Salzgeber (no description text),
-- the Pineapple zine, and sources with no working importer. No legacy fallback.
--
-- Outcomes, recorded by record_marketplace_relevance_reclassify():
--   approve  error cleared; the stall job commits the row (group 'reclassified')
--   reject   closed as rejected (relevance_negative)
--   review   stays parked for a person, now with the Jev verdict
--   skip     Jev could not judge it (no usable public text); marked so it is
--            never re-asked
-- The legacy verdict is kept under classification_result.previous_classification.
--
-- Driven every 5 minutes: the cron picks up to 40 row ids and enqueues one
-- runtime job posting {reclassify_legacy:true, reclassify_ids:[...]} to
-- marketplace-relevance. Selection stays in SQL because it takes ~6s, too close
-- to PostgREST's 8s ceiling. Rows from unlisted sources are never picked.
set local lock_timeout = '5s';

create or replace function public.marketplace_relevance_reclassify_candidates(p_ids uuid[], p_source_names text[])
returns table(id uuid, entity_type text, source_name text, raw_data jsonb, normalized_data jsonb, updated_at timestamptz)
language sql stable security definer set search_path = '' as $fn$
  select s.id, s.entity_type, s.source_name, s.raw_data, s.normalized_data, s.updated_at
    from public.ingestion_staging s
   where s.id = any(p_ids[1:100])
     and s.target_table = 'marketplace_listings' and s.disposition = 'pending'
     and s.ai_validation_status = 'approved' and s.review_status in ('auto','approved')
     and s.error_message = 'relevance_needs_review'
     and s.classification_result->>'classifier' = 'legacy_cf_validated_v2'
     and s.classification_result->>'observed_relevance_answer' is distinct from 'true'
     and not (s.classification_result ? 'reclassify_skipped')
     and s.source_name = any(p_source_names)
     and not exists (select 1 from public.admin_review_decisions d
                     where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff')
   order by s.created_at, s.id
$fn$;

create or replace function public.record_marketplace_relevance_reclassify(
  p_staging_id uuid, p_expected_updated_at timestamptz, p_classification jsonb, p_decision text)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare changed uuid; score numeric;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', current_user) not in ('service_role','postgres') then
    raise exception 'Service actor required' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve','reject','review','skip') or p_classification is null
     or jsonb_typeof(p_classification) is distinct from 'object' or octet_length(p_classification::text) > 16384 then
    raise exception 'Invalid reclassify result';
  end if;
  if p_decision <> 'skip' then
    if p_classification->>'classifier' is distinct from 'jev-product-relevance-v1'
       or jsonb_typeof(p_classification->'lgbti_relevance_score') is distinct from 'number'
       or coalesce(jsonb_typeof(p_classification->'lgbti_relevant'), 'missing')
          not in ('boolean', case when p_decision = 'review' then 'null' else 'boolean' end) then
      raise exception 'Invalid reclassify result';
    end if;
    score := (p_classification->>'lgbti_relevance_score')::numeric;
    if score < 0 or score > 1 then raise exception 'Invalid relevance probability'; end if;
    if (p_decision = 'approve' and p_classification->'lgbti_relevant' <> 'true'::jsonb)
       or (p_decision = 'reject' and p_classification->'lgbti_relevant' <> 'false'::jsonb) then
      raise exception 'Relevance direction conflicts with action';
    end if;
  end if;

  update public.ingestion_staging s set
    classification_result = case when p_decision = 'skip'
      then s.classification_result || jsonb_build_object('reclassify_skipped', coalesce(p_classification->>'reason', 'no_evidence'),
                                                         'reclassify_skipped_at', now())
      else p_classification || jsonb_build_object('previous_classification', s.classification_result) end,
    ai_confidence_score = case when p_decision = 'skip' then s.ai_confidence_score else score end,
    disposition = case when p_decision = 'reject' then 'rejected' else s.disposition end,
    error_message = case p_decision when 'reject' then 'relevance_negative' when 'approve' then null else s.error_message end,
    updated_at = now()
  where s.id = p_staging_id and s.updated_at = p_expected_updated_at
    and s.target_table = 'marketplace_listings' and s.disposition = 'pending'
    and s.error_message = 'relevance_needs_review'
    and s.classification_result->>'classifier' = 'legacy_cf_validated_v2'
    and s.classification_result->>'observed_relevance_answer' is distinct from 'true'
    and not (s.classification_result ? 'reclassify_skipped')
    and not exists (select 1 from public.admin_review_decisions d
                    where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff')
  returning s.id into changed;
  if changed is null then return false; end if;

  insert into public.ingestion_events(staging_id, stage, new_status, actor, payload)
  values (changed, 'relevance_jev_reclassify',
          case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' when 'review' then 'pending_review' else 'skipped' end,
          'marketplace-relevance', jsonb_build_object('decision', p_decision, 'classification', p_classification));
  return true;
end $fn$;

revoke all on function public.marketplace_relevance_reclassify_candidates(uuid[], text[]),
  public.record_marketplace_relevance_reclassify(uuid, timestamptz, jsonb, text) from public, anon, authenticated;
grant execute on function public.marketplace_relevance_reclassify_candidates(uuid[], text[]),
  public.record_marketplace_relevance_reclassify(uuid, timestamptz, jsonb, text) to service_role;

-- The stall job commits re-run rows Jev approved.
create or replace function api_private.marketplace_stall_group(s public.ingestion_staging)
returns text language sql stable set search_path = '' as $fn$
  select case
    when s.target_table is distinct from 'marketplace_listings' or s.disposition is distinct from 'pending'
      or s.ai_validation_status is distinct from 'approved' or s.review_status not in ('auto','approved') then null
    when exists (select 1 from public.admin_review_decisions d
                 where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff') then null
    when s.classification_result is null and s.dedup_status = 'duplicate' and s.error_message is null then
      (select case when l.status = 'active' and l.lgbti_relevance_score >= 0.5 then 'inherit' else 'retire' end
         from public.marketplace_listings l
        where l.id = s.dedup_match_id and l.source_type = s.source_type and l.source_entity_id = s.source_entity_id)
    when s.error_message = 'relevance_needs_review'
      and s.classification_result->>'classifier' = 'legacy_cf_validated_v2'
      and s.classification_result->>'observed_relevance_answer' = 'true'
      and (s.classification_result->>'answer_confidence')::numeric >= 0.6 then 'legacy_true'
    when s.error_message is null
      and s.classification_result->>'classifier' = 'jev-product-relevance-v1'
      and s.classification_result->'lgbti_relevant' = 'true'::jsonb
      and s.classification_result ? 'previous_classification' then 'reclassified'
    when s.error_message is null and s.classification_result->'lgbti_relevant' = 'false'::jsonb then 'negative'
  end
$fn$;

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
         case when m.grp in ('inherit','legacy_true','reclassified') then 'approved' else 'rejected' end,
         'marketplace_staging_stall_resolution',
         jsonb_build_object('policy', 'marketplace_staging_stall:v1:' || m.grp, 'listing_id', m.listing_id, 'before', m.before)
    from _mss m;

  select array_agg(id) into v_commit from _mss where grp in ('inherit','legacy_true','reclassified');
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

revoke all on function api_private.marketplace_stall_group(public.ingestion_staging),
  api_private.resolve_marketplace_staging_stalls(integer, boolean) from public, anon, authenticated;

-- Driver: picks the next ids itself (no PostgREST statement ceiling here), one
-- open runtime job at a time, and waits 30 minutes after a failed run. The
-- source list lives on the registry row; a repo test keeps it equal to
-- PUBLIC_MARKETPLACE_SOURCES in the edge function.
create or replace function api_private.enqueue_marketplace_reclassify(p_batch integer default 40)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_sources text[]; v_ids uuid[]; v_job bigint;
begin
  select array(select jsonb_array_elements_text(action->'source_names')) into v_sources
    from public.admin_automations where slug = 'marketplace_relevance_legacy_reclassify' and enabled;
  if v_sources is null then return jsonb_build_object('skipped','paused'); end if;
  if exists (select 1 from public.runtime_jobs j where j.dedupe_key = 'marketplace_reclassify'
             and j.status in ('queued','running')) then
    return jsonb_build_object('skipped','job_open');
  end if;
  if exists (select 1 from public.runtime_jobs j where j.dedupe_key = 'marketplace_reclassify'
             and j.status <> 'succeeded' and j.finished_at > now() - interval '30 minutes'
             and j.id = (select max(id) from public.runtime_jobs where dedupe_key = 'marketplace_reclassify')) then
    return jsonb_build_object('skipped','backoff');
  end if;

  select array_agg(id) into v_ids from (
    select s.id from public.ingestion_staging s
     where s.target_table = 'marketplace_listings' and s.disposition = 'pending'
       and s.ai_validation_status = 'approved' and s.review_status in ('auto','approved')
       and s.error_message = 'relevance_needs_review'
       and s.classification_result->>'classifier' = 'legacy_cf_validated_v2'
       and s.classification_result->>'observed_relevance_answer' is distinct from 'true'
       and not (s.classification_result ? 'reclassify_skipped')
       and s.source_name = any(v_sources)
       and not exists (select 1 from public.admin_review_decisions d
                       where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff')
     order by s.created_at, s.id
     limit least(greatest(coalesce(p_batch, 40), 1), 100)) x;
  if v_ids is null then return jsonb_build_object('skipped','no_work'); end if;

  insert into public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  values ('invoke_function', 'marketplace_reclassify',
          jsonb_build_object('function', 'marketplace-relevance',
                             'body', jsonb_build_object('reclassify_legacy', true, 'reclassify_ids', to_jsonb(v_ids),
                                                        'jev_max_attempts', cardinality(v_ids)),
                             'timeout_ms', 140000),
          1, 240, 150)
  on conflict (dedupe_key) where status in ('queued','running') and dedupe_key is not null do nothing
  returning id into v_job;
  return jsonb_build_object('job_id', v_job, 'rows', cardinality(v_ids));
end $fn$;

revoke all on function api_private.enqueue_marketplace_reclassify(integer) from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('marketplace_relevance_legacy_reclassify', 'Re-run parked legacy marketplace relevance through Jev',
  'Re-judge legacy rows the old classifier answered not relevant, using the Jev product classifier, for sources whose public text may be sent to Jev. Approved rows are committed by the stall job; rejected rows are closed; uncertain rows stay parked for a person.',
  'system', true, '{"type":"schedule"}', '[]',
  '{"fn":"api_private.enqueue_marketplace_reclassify","type":"cron","command":"set statement_timeout=''60s''; select api_private.enqueue_marketplace_reclassify(40);","jobname":"marketplace_relevance_legacy_reclassify","source_names":["adamssceptre","autostraddle","backroomgear","beefcakeswimwear","bigbudpress","charliebymz","effenberger","fetchshop","gfwclothing","mr-riegillio","ohmyfantasy","orttu","peaudeloup","pridesocks","prowlerred","puppyplayexpert","regulation","rubbertwunk","rufskin","ryvkstudio","spectrumoutfitters","twink-x","wetforher","androgynousfox","ashandchess","automicgold","breedwell","cellblock13","cherrykitten","creamteamberlin","cuffed","dancesafe","dapperboi","demask","dernholt","dfranklincreation","einfachknutschen","flavnt","friend-of-dorothy","gc2b","goodboyunderwear","humanbynature","jeufcycling","jockstraps","kink3d","kinkediciones","kirrinfinch","latexforever","loopearplugs","lorandlajos","marekrichard","nastypig","nattaup","newyorktoycollective","nothosaur","origamicustoms","provocateur","pvc-up","queerlit","rodeoh","rsscsports","spectrumboutique","spitfireleather","strappmetal","supawear","teamm8","thetribeberlin","tomboyx","wegan","wildfang","wildflowersex","barcodeberlin","forttroff","garconmodel","gaystheword","invinciblerubber","mrsleather","ontracks","queerbooks","rubaddiction"]}',
  '1-59/5 * * * *')
on conflict (slug) do nothing;

select cron.schedule('marketplace_relevance_legacy_reclassify', '1-59/5 * * * *',
  $c$set statement_timeout='60s'; select api_private.enqueue_marketplace_reclassify(40);$c$);

do $verify$
declare
  base jsonb := jsonb_build_object('id', gen_random_uuid(), 'target_table', 'marketplace_listings', 'disposition', 'pending',
    'ai_validation_status', 'approved', 'review_status', 'approved', 'dedup_status', 'unique');
  approved_row jsonb := base || jsonb_build_object('classification_result', jsonb_build_object(
    'classifier', 'jev-product-relevance-v1', 'lgbti_relevant', true, 'lgbti_relevance_score', 0.9,
    'previous_classification', jsonb_build_object('classifier', 'legacy_cf_validated_v2')));
  fresh_row jsonb := base || jsonb_build_object('classification_result', jsonb_build_object(
    'classifier', 'jev-product-relevance-v1', 'lgbti_relevant', true, 'lgbti_relevance_score', 0.9));
  parked_row jsonb := base || jsonb_build_object('error_message', 'relevance_needs_review', 'classification_result', jsonb_build_object(
    'classifier', 'legacy_cf_validated_v2', 'observed_relevance_answer', 'false', 'answer_confidence', 0, 'lgbti_relevance_score', 1));
begin
  -- P1 the stall job commits a re-run Jev approval, not a first-pass Jev row
  -- (the domain queue owns those), and still never decides a parked legacy row.
  if api_private.marketplace_stall_group(jsonb_populate_record(null::public.ingestion_staging, approved_row)) is distinct from 'reclassified' then
    raise exception 'P1: a re-run Jev approval is not committed by the stall job';
  end if;
  if api_private.marketplace_stall_group(jsonb_populate_record(null::public.ingestion_staging, fresh_row)) is not null then
    raise exception 'P1: a first-pass Jev row is claimed by the stall job';
  end if;
  if api_private.marketplace_stall_group(jsonb_populate_record(null::public.ingestion_staging, parked_row)) is not null then
    raise exception 'P1: a parked legacy row is classified by the stall job';
  end if;

  -- P2 only the service role reaches the new RPCs.
  if has_function_privilege('anon', 'public.record_marketplace_relevance_reclassify(uuid,timestamptz,jsonb,text)', 'execute')
     or has_function_privilege('authenticated', 'public.record_marketplace_relevance_reclassify(uuid,timestamptz,jsonb,text)', 'execute')
     or has_function_privilege('anon', 'public.marketplace_relevance_reclassify_candidates(uuid[],text[])', 'execute')
     or has_function_privilege('authenticated', 'public.marketplace_relevance_reclassify_candidates(uuid[],text[])', 'execute') then
    raise exception 'P2: reclassify RPCs are reachable outside the service role';
  end if;

  -- P3 the driver job exists and matches its registry row.
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'marketplace_relevance_legacy_reclassify' and a.enabled and j.active and j.schedule = a.schedule) then
    raise exception 'P3: driver job missing or out of step with its registry row';
  end if;
end $verify$;
