-- Bind cohort IDs before news publication checks; preserve all native gates.
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.commit_news_staging_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(staging_id uuid, article_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  r          record;
  res        record;
  v_staged_q text;
  v_ids uuid[] := nullif(current_setting('app.ingestion_staging_ids', true), '')::uuid[];
  v_selector text;
begin
  v_selector :=
    $selector$    select s.id, s.enriched_data
      from public.ingestion_staging s
     where s.target_table = 'news_articles'
       /* cohort */
       and s.disposition in ('pending','approved')
       and s.ai_validation_status = 'approved'
       and (s.dedup_status in ('unique','duplicate','merge_candidate') or s.dedup_status is null)
       and (s.review_status in ('auto','approved') or s.review_status is null)
       -- RULE 2, as a SELECTOR rather than a post-hoc repair: only rows whose
       -- article does not exist yet. A row that already matches a live article
       -- is not stranded — its content is published — and re-committing it can
       -- only do harm, because the item function's
       -- `coalesce(v_quality_status, quality_status)` would overwrite a live
       -- `passed` with this row's months-old `review` or `rejected`. Measured:
       -- 427 live indexable articles sit in exactly that overlap. Matching the
       -- item function's own two-key lookup (fingerprint, then url) keeps the
       -- selector and the committer agreeing about what "exists" means.
       and not exists (
         select 1 from public.news_articles a
          where a.fingerprint = public.news_compute_fingerprint(
                  nullif(btrim(coalesce(s.normalized_data->>'title',
                                        s.normalized_data->>'name', '')), ''),
                  coalesce(nullif(s.normalized_data->>'published_at','')::timestamptz,
                           nullif(s.normalized_data->'dates'->>'start','')::timestamptz,
                           nullif(s.normalized_data->'metadata'->>'published_at','')::timestamptz,
                           now()),
                  coalesce(nullif(s.normalized_data->>'source_id','')::uuid,
                           nullif(s.normalized_data->'metadata'->>'source_id','')::uuid),
                  nullif(btrim(coalesce(s.normalized_data->>'url',
                    case when jsonb_array_length(coalesce(s.normalized_data->'urls','[]'::jsonb)) > 0
                         then s.normalized_data->'urls'->>0 end,
                    s.normalized_data->'metadata'->>'url')), '')))
       and not exists (
         select 1 from public.news_articles a
          where a.url = nullif(btrim(coalesce(s.normalized_data->>'url',
                  case when jsonb_array_length(coalesce(s.normalized_data->'urls','[]'::jsonb)) > 0
                       then s.normalized_data->'urls'->>0 end,
                  s.normalized_data->'metadata'->>'url')), ''))
     order by s.created_at asc
     limit $2
     for update skip locked
$selector$;
  IF v_ids IS NOT NULL THEN
    v_selector := replace(v_selector, '/* cohort */', 'AND s.id = ANY($1)');
  ELSE
    v_selector := replace(v_selector, '/* cohort */', '');
  END IF;
  FOR r IN EXECUTE v_selector USING v_ids, p_limit
  loop
    begin
      v_staged_q := nullif(r.enriched_data->>'quality_status', '');

      select * into res from public.commit_news_staging_item(r.id, 'batch');

      -- Rule 1: withhold anything that does not hold a passing verdict. Scoped
      -- to `inserted` because the selector guarantees this batch only ever
      -- inserts (rule 2), so an `updated` here would mean the selector and the
      -- item function disagree about what exists — in which case touching
      -- `seo_indexable` on somebody else's live article is the last thing to do.
      if res.article_id is not null and res.action = 'inserted' then
        update public.news_articles
           set seo_indexable = false
         where id = res.article_id
           and coalesce(quality_status, '') <> 'passed'
           and seo_indexable;
      end if;

      staging_id := r.id; article_id := res.article_id; action := res.action;
      return next;
    exception when others then
      update public.ingestion_staging set
        disposition   = 'rejected',
        error_message = 'commit_fn: ' || sqlerrm,
        updated_at    = now()
       where id = r.id;
      insert into public.ingestion_events (staging_id, stage, new_status, actor, payload)
      values (r.id, 'commit', 'rejected', 'batch', jsonb_build_object('error', sqlerrm));
    end;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.run_ingestion_domain_sql_stage(p_lease_token uuid, p_stage text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_domain text;v_ids uuid[];v_fn text;v_result jsonb:='[]';v_job uuid;v_rec record;
 v_processed integer:=0;v_changed integer:=0;v_failed integer:=0;v_before integer;v_after integer;v_rows integer;
BEGIN
 IF NOT public.ingestion_domain_lease_valid(p_lease_token) THEN RAISE EXCEPTION 'stale ingestion lease' USING ERRCODE='40001';END IF;
 SELECT q.domain,array_agg(q.staging_id) INTO v_domain,v_ids FROM api_private.ingestion_domain_queue q
 WHERE q.lease_token=p_lease_token AND q.lease_expires_at>now() GROUP BY q.domain;
 PERFORM 1 FROM api_private.ingestion_domain_queue WHERE lease_token=p_lease_token FOR UPDATE;
 IF v_domain IS NULL OR cardinality(v_ids)>10 THEN RAISE EXCEPTION 'invalid cohort';END IF;
 PERFORM set_config('app.ingestion_staging_ids',v_ids::text,true);
 PERFORM set_config('matching.news_commit_staging_ids',v_ids::text,true);
 -- Terminal cohorts need acknowledgement, with no native commit scan.
 IF p_stage IN ('commit','commit_backlog') AND NOT EXISTS(
  SELECT 1 FROM public.ingestion_staging WHERE id=ANY(v_ids) AND disposition IN ('pending','approved')
 ) THEN
  RETURN jsonb_build_object('items_examined',cardinality(v_ids),'items_processed',0,
   'items_succeeded',0,'items_failed',0,'results','[]'::jsonb,'skipped','terminal_cohort');
 END IF;
 SELECT count(*) INTO v_before FROM public.ingestion_events WHERE staging_id=ANY(v_ids) AND stage='commit' AND payload ? 'error';
 IF p_stage='commit' THEN
  v_fn:=CASE v_domain WHEN 'venue' THEN 'commit_venue_staging_batch' WHEN 'event' THEN 'commit_event_staging_batch'
   WHEN 'personality' THEN 'commit_personality_staging_batch' WHEN 'news' THEN 'commit_news_staging_batch'
   WHEN 'marketplace' THEN 'commit_marketplace_staging_batch' END;
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(c)),''[]''::jsonb) FROM public.%I($1) c',v_fn) INTO v_result USING cardinality(v_ids);
  SELECT count(*),count(*) FILTER(WHERE r->>'action' IN('inserted','updated')),count(*) FILTER(WHERE r->>'action' IN('error','rejected'))
  INTO v_processed,v_changed,v_failed FROM jsonb_array_elements(v_result) r;
 ELSIF p_stage='commit_backlog' AND v_domain='news' THEN
  FOR v_job IN SELECT DISTINCT job_id FROM public.ingestion_staging WHERE id=ANY(v_ids) AND job_id IS NOT NULL
   AND disposition='pending' AND coalesce(review_status,'auto') NOT IN('pending_review','rejected')
   AND coalesce(enriched_data->>'quality_status','') NOT IN('rejected','review','')
  LOOP
   SELECT * INTO v_rec FROM public.news_commit_staging_batch(v_job,null,cardinality(v_ids));
   v_processed:=v_processed+coalesce(v_rec.inserted,0)+coalesce(v_rec.updated,0)+coalesce(v_rec.skipped,0)+coalesce(v_rec.errors,0);
   v_changed:=v_changed+coalesce(v_rec.inserted,0)+coalesce(v_rec.updated,0);v_failed:=v_failed+coalesce(v_rec.errors,0);
   v_result:=v_result||coalesce(v_rec.details,'[]');
  END LOOP;
 ELSIF p_stage='propagate' AND v_domain='marketplace' THEN
  WITH latest AS MATERIALIZED(
   SELECT DISTINCT ON(s.target_record_id) s.target_record_id lid,s.classification_result c,s.disposition,s.review_status
   FROM public.ingestion_staging s JOIN public.marketplace_listings l ON l.id=s.target_record_id
   WHERE s.id=ANY(v_ids) AND s.entity_type='marketplace' AND s.classification_result IS NOT NULL AND l.lgbti_relevance_score IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.ingestion_staging newer WHERE newer.target_record_id=s.target_record_id
     AND newer.entity_type='marketplace' AND newer.classification_result IS NOT NULL
     AND (newer.updated_at,newer.id)>(s.updated_at,s.id))
   ORDER BY s.target_record_id,s.updated_at DESC,s.id
  ),cand AS(SELECT * FROM latest WHERE disposition='committed' AND review_status='approved'
   AND c @> '{"lgbti_relevant":true}' AND c->>'routing_decision' IS DISTINCT FROM 'review'
   AND CASE WHEN jsonb_typeof(c->'lgbti_relevance_score')='number' THEN(c->>'lgbti_relevance_score')::numeric BETWEEN 0.7 AND 1 ELSE false END)
  UPDATE public.marketplace_listings l SET lgbti_relevance_score=(cand.c->>'lgbti_relevance_score')::numeric,
   sensitivity_flags=coalesce(cand.c->'sensitivity_flags','[]'),classified_at=now(),updated_at=now()
  FROM cand WHERE l.id=cand.lid AND l.lgbti_relevance_score IS NULL;
  GET DIAGNOSTICS v_changed=ROW_COUNT;v_processed:=v_changed;
 ELSE RAISE EXCEPTION 'unsupported SQL stage';END IF;
 SELECT count(*) INTO v_after FROM public.ingestion_events WHERE staging_id=ANY(v_ids) AND stage='commit' AND payload ? 'error';
 v_failed:=greatest(v_failed,v_after-v_before);
 RETURN jsonb_build_object('items_examined',cardinality(v_ids),'items_processed',greatest(v_processed,v_changed+v_failed),
  'items_succeeded',v_changed,'items_failed',v_failed,'results',v_result);
END $function$;
