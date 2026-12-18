-- Marketplace staging: resolve approved rows that can never reach commit.
-- Owner decision 2026-12-18.
--
-- commit_marketplace_staging_batch only takes rows whose classification_result
-- says lgbti_relevant=true. ~30.6k approved marketplace rows were stuck in
-- front of that gate in four shapes this file resolves (group D, legacy rows
-- the classifier judged not relevant, is deliberately left for a decision):
--
--   inherit (A)   A re-fetch of a product that is already an active listing
--       (same source, same source_entity_id, dedup_status='duplicate') whose
--       listing passed relevance (score >= 0.5). marketplace-relevance skips
--       every duplicate ("the commit path discards it anyway"), but commit
--       does NOT discard it: it updates the listing (price history, stock,
--       fields). So every product refresh stalled here forever. The row takes
--       the listing's own verdict, labelled inherited_from_listing.
--   retire (B)    The same re-fetch shape, but the listing is inactive or
--       below 0.5. Committing would refresh or revive a listing that should
--       not be live. Closed as rejected; the listing is not touched.
--   legacy_true (C)  legacy_cf_validated_v2 rows parked as
--       relevance_needs_review whose own answer was relevant (confidence
--       >= 0.6). In that data lgbti_relevance_score is the confidence of the
--       answer, not relevance, which is why it never decided them. Marked
--       relevant.
--   negative (leftover)  Pending rows already classified not relevant that
--       nothing closed. Closed as rejected (relevance_negative).
--
-- A and C rows are committed by this function directly, as one cohort through
-- the app.ingestion_staging_ids hook commit already reads: the domain queue
-- runs commit at about 128 rows an hour behind a 15k-row backlog.
--
-- Safeguards: rows a staff member decided (admin_review_decisions) are
-- skipped, as record_marketplace_relevance skips them; FOR UPDATE SKIP LOCKED;
-- every change writes an ingestion_events row carrying the prior values.
-- Runs every 10 minutes because shape A recurs on every product refresh.
set local lock_timeout = '5s';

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

  return jsonb_build_object('dry_run', false, 'by_group', v_by, 'commit_attempted', coalesce(cardinality(v_commit), 0),
                            'commit_results', v_committed);
end $fn$;

revoke all on function api_private.marketplace_stall_group(public.ingestion_staging),
  api_private.resolve_marketplace_staging_stalls(integer, boolean) from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('marketplace_staging_stall_resolution', 'Resolve stalled marketplace staging rows',
  'Give re-fetches of live relevant listings their listing''s verdict and commit them; mark legacy rows the classifier answered relevant; close re-fetches of inactive or low-relevance listings and unclosed negatives. Never decides legacy rows answered not relevant.',
  'system', true, '{"type":"schedule"}', '[]',
  '{"fn":"api_private.resolve_marketplace_staging_stalls","type":"cron","command":"set statement_timeout=''110s''; select api_private.resolve_marketplace_staging_stalls(300,false);","jobname":"marketplace_staging_stall_resolution"}',
  '3-59/10 * * * *')
on conflict (slug) do nothing;

select cron.schedule('marketplace_staging_stall_resolution', '3-59/10 * * * *',
  $c$set statement_timeout='110s'; select api_private.resolve_marketplace_staging_stalls(300,false);$c$);

do $verify$
declare
  base jsonb := jsonb_build_object('id', gen_random_uuid(), 'target_table', 'marketplace_listings', 'disposition', 'pending',
    'ai_validation_status', 'approved', 'review_status', 'approved', 'dedup_status', 'unique',
    'error_message', 'relevance_needs_review');
  d_row jsonb := base || jsonb_build_object('classification_result', jsonb_build_object('classifier', 'legacy_cf_validated_v2',
    'observed_relevance_answer', 'false', 'answer_confidence', 0, 'lgbti_relevance_score', 1));
  c_row jsonb := base || jsonb_build_object('classification_result', jsonb_build_object('classifier', 'legacy_cf_validated_v2',
    'observed_relevance_answer', 'true', 'answer_confidence', 0.8, 'lgbti_relevance_score', 0.8));
begin
  -- P1 a legacy row the classifier answered not relevant (group D) is never classified,
  -- whatever its score says; the same row answered relevant is (positive control).
  if api_private.marketplace_stall_group(jsonb_populate_record(null::public.ingestion_staging, d_row)) is not null then
    raise exception 'P1: a not-relevant legacy row is classified for resolution';
  end if;
  if api_private.marketplace_stall_group(jsonb_populate_record(null::public.ingestion_staging, c_row)) is distinct from 'legacy_true' then
    raise exception 'P1: a relevant legacy row is not classified legacy_true';
  end if;

  -- P2 the recurring job exists and matches its registry row.
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'marketplace_staging_stall_resolution' and a.enabled and j.active and j.schedule = a.schedule) then
    raise exception 'P2: recurring job missing or out of step with its registry row';
  end if;
end $verify$;
