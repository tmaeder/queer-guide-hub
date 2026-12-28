-- Exact RSS publisher identity is not a content-quality decision. Existing
-- duplicate receipts remain subject to the normal strict replay resolver;
-- changed receipts need the same enrichment/quality/recovery as other news.
-- No existing staging row, content, disposition or review is modified here.
create or replace function api_private.rss_matched_source_quality_eligible(s public.ingestion_staging)
returns boolean language sql immutable set search_path='' as $fn$
 select coalesce(s.target_table='news_articles' and s.source_name='rss-news' and s.source_type='rss-news'
  and s.ai_validation_status='approved' and s.dedup_status='duplicate' and s.dedup_match_table='news_articles' and s.dedup_match_id is not null
  and s.dedup_match_score>=0.98 and s.dedup_details->>'match_type'='rss_source_url_exact'
  and s.disposition='pending' and s.review_status in('auto','pending_review')
  and s.reviewed_by is null and s.reviewed_at is null and s.review_notes is null and s.target_record_id is null
  and lower(coalesce(s.dedup_details->>'manual_hold','false'))<>'true'
  and lower(coalesce(s.enriched_data->>'manual_hold','false'))<>'true'
  and lower(coalesce(s.enriched_data->>'manual_review_required','false'))<>'true'
  and s.source_entity_id=s.normalized_data->>'sourceId'
  and s.source_entity_id=s.normalized_data#>>'{urls,0}'
  and s.source_entity_id=s.normalized_data#>>'{metadata,url}'
  and s.source_entity_id=s.raw_data->>'url'
  and s.raw_data->>'source_id'=s.normalized_data#>>'{metadata,source_id}'
  and case when jsonb_typeof(s.normalized_data->'urls')='array'
    then jsonb_array_length(s.normalized_data->'urls')=1 else false end, false);
$fn$;
revoke all on function api_private.rss_matched_source_quality_eligible(public.ingestion_staging) from public,anon,authenticated;
grant execute on function api_private.rss_matched_source_quality_eligible(public.ingestion_staging) to service_role;

-- Keep the normal candidate path/index untouched; the extra bounded branch
-- starts from active pending news (existing reconcile cursor index), not all
-- historical RSS receipts. Preserve the original global attempt/time ordering.
create or replace function public.news_quality_enhance_candidates(p_pipeline_run_id uuid,p_limit integer)
returns table(id uuid, normalized_data jsonb, enriched_data jsonb)
language sql stable security invoker set search_path='' as $fn$
 select c.id,c.normalized_data,c.enriched_data from (
  (select s.id,s.normalized_data,s.enriched_data,s.created_at
   from public.ingestion_staging s
   where s.target_table='news_articles' and s.enrichment_status in('enriched','completed','failed')
    and s.disposition='pending' and s.dedup_status<>'duplicate' and s.enriched_data->>'quality_status' is null
    and (p_pipeline_run_id is null or s.pipeline_run_id=p_pipeline_run_id)
   order by s.enriched_data->'quality_attempts' asc nulls first,s.created_at,s.id
   limit greatest(1,least(coalesce(p_limit,24),60)))
  union all
  (select s.id,s.normalized_data,s.enriched_data,s.created_at
   from public.ingestion_staging s
   where s.target_table='news_articles' and s.disposition='pending' and s.dedup_status='duplicate'
    and s.enrichment_status in('enriched','completed','failed') and s.enriched_data->>'quality_status' is null
    and api_private.rss_matched_source_quality_eligible(s)
    and (p_pipeline_run_id is null or s.pipeline_run_id=p_pipeline_run_id)
   order by s.enriched_data->'quality_attempts' asc nulls first,s.created_at,s.id
   limit greatest(1,least(coalesce(p_limit,24),60)))
 ) c order by c.enriched_data->'quality_attempts' asc nulls first,c.created_at,c.id
 limit greatest(1,least(coalesce(p_limit,24),60));
$fn$;
revoke all on function public.news_quality_enhance_candidates(uuid,integer) from public,anon,authenticated;
grant execute on function public.news_quality_enhance_candidates(uuid,integer) to service_role;

-- The existing truncated-article recovery still requires ALL its original
-- source/policy predicates, lease, exact review state and subsequent recheck.
do $patch$
declare
 d text; code text; f regprocedure;
 a constant text:='and s.dedup_status is distinct from ''duplicate''';
 b constant text:='and (s.dedup_status is distinct from ''duplicate'' or api_private.rss_matched_source_quality_eligible(s))';
begin
 foreach f in array array['api_private.review_news_source_recovery_eligible(public.ingestion_staging)'::regprocedure,
  'api_private.enqueue_review_news_source_recovery(integer,boolean)'::regprocedure] loop
  d:=pg_get_functiondef(f);
  code:=regexp_replace(pg_get_functiondef(f), '--[^' || chr(10) || ']*', '', 'g');
  if position(b in code)>0 then continue; end if;
  if (length(code)-length(replace(code,a,'')))/length(a)<>1
   or (length(d)-length(replace(d,a,'')))/length(a)<>1 then
   raise exception 'RSS source recovery eligibility anchor changed: %',f;
  end if;
  execute replace(d,a,b);
 end loop;
end;
$patch$;

-- A held or edited receipt must not be changed by an in-flight LLM worker.
-- Recheck exact-source eligibility inside the existing locked enrichment
-- writer; normal non-RSS/non-exact processing remains byte-for-byte unchanged.
do $guard$
declare
 d text; code text;
 a constant text:='  SELECT enriched_data INTO v_before FROM ingestion_staging WHERE id = p_staging_id FOR UPDATE;';
 b constant text:=$replacement$  SELECT enriched_data INTO v_before FROM ingestion_staging WHERE id = p_staging_id FOR UPDATE;
  IF p_actor IN ('pipeline-enrich-news','pipeline-quality-enhance') AND EXISTS (
    SELECT 1 FROM public.ingestion_staging s WHERE s.id=p_staging_id
      AND s.source_name='rss-news' AND s.dedup_status='duplicate'
      AND s.dedup_details->>'match_type'='rss_source_url_exact'
      AND NOT api_private.rss_matched_source_quality_eligible(s)
  ) THEN
    RAISE EXCEPTION 'RSS matched source review or identity changed' USING ERRCODE='PT409';
  END IF;$replacement$;
begin
 d:=pg_get_functiondef('public.apply_enrichment(uuid,uuid,text,jsonb,text,text,text,integer,jsonb)'::regprocedure);
 code:=regexp_replace(pg_get_functiondef('public.apply_enrichment(uuid,uuid,text,jsonb,text,text,text,integer,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position(b in code)>0 then return; end if;
 if (length(code)-length(replace(code,a,'')))/length(a)<>1
  or (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'RSS matched source enrichment writer anchor changed'; end if;
 execute replace(d,a,b);
end;
$guard$;
