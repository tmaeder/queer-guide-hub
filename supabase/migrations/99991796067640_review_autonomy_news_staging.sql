-- Review autonomy, arm 12: rss-news staging rows whose feed gives only a teaser.
--
-- Measured 2026-11-30: ~146 rows sit in review_status='pending_review' blocked only
-- by truncated_body (optionally image_unusable / entity_links_pending_review), with
-- quality-gate relevance ~0.83. The feed publishes an excerpt and a link; there is
-- no fuller body to wait for.
--
-- Remedy: approve and commit through commit_news_staging_item, the same path an
-- admin approval takes. The article keeps its blocked reasons, so
-- news_enforce_seo_indexable keeps it out of the index; it is readable as an
-- excerpt with the source link. Rows younger than 6 h are left for the text
-- recovery retry. Rows with under 80 characters of text are rejected: a title alone
-- is not an article. Anything with low_relevance / satire / advertorial / low_quality /
-- low_confidence / manual_review_requested is not touched here.
set local lock_timeout='5s';

create or replace function api_private.run_review_autonomy_news_staging(p_batch integer default 100, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_limit integer := greatest(0, least(500, coalesce(p_batch,0)));
 v_done integer := 0; v_failed integer := 0; v_empty integer := 0; r record;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_autonomy_news_staging')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;
 for r in select s.id, s.enriched_data,
   length(coalesce(nullif(btrim(s.normalized_data->>'content'),''),nullif(btrim(s.normalized_data->>'description'),''),
    nullif(btrim(s.normalized_data->>'excerpt'),''),'')) text_len
  from public.ingestion_staging s
  where s.target_table='news_articles' and s.source_name='rss-news'
   and s.disposition='pending' and s.review_status='pending_review'
   and s.reviewed_by is null and s.reviewed_at is null
   and s.enrichment_status in ('enriched','completed')
   and s.created_at < now()-interval '6 hours'
   and jsonb_typeof(s.enriched_data->'auto_publish_blocked_reasons')='array'
   and s.enriched_data->'auto_publish_blocked_reasons' ? 'truncated_body'
   and s.enriched_data->'auto_publish_blocked_reasons' <@ '["truncated_body","image_unusable","entity_links_pending_review"]'::jsonb
   and coalesce((s.enriched_data#>>'{quality_decision,relevanceScore}')::numeric,0) >= 0.75
  order by s.created_at, s.id limit v_limit for update skip locked
 loop
  if r.text_len < 80 then
   v_empty := v_empty+1;
   if not p_dry_run then
    update public.ingestion_staging set review_status='rejected', disposition='rejected', reviewed_at=now(), updated_at=now(),
     review_notes='auto-autonomy:v1 rejected: feed supplied under 80 characters of text, nothing to publish'
    where id=r.id;
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ingestion_staging',r.id,'autonomy_news_teaser_empty_rejected',jsonb_build_object('review_status','pending_review'),
     jsonb_build_object('review_status','rejected'));
   end if;
   continue;
  end if;
  v_done := v_done+1;
  if not p_dry_run then
   begin
    update public.ingestion_staging set review_status='approved', reviewed_at=now(), updated_at=now(),
     review_notes='auto-autonomy:v1 approved: feed supplies a teaser only; published as excerpt with source link'
    where id=r.id;
    perform public.commit_news_staging_item(r.id, 'auto-autonomy:v1 teaser-only feed item');
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ingestion_staging',r.id,'autonomy_news_teaser_committed',jsonb_build_object('review_status','pending_review'),
     (select jsonb_build_object('review_status',review_status,'disposition',disposition,'target_record_id',target_record_id)
      from public.ingestion_staging where id=r.id));
   exception when others then
    v_done := v_done-1; v_failed := v_failed+1;
   end;
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'news_teaser_committed',v_done,'news_teaser_failed',v_failed,'news_teaser_empty_rejected',v_empty);
end $fn$;

revoke all on function api_private.run_review_autonomy_news_staging(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy_news_staging(integer,boolean) to service_role;

select cron.schedule('review_autonomy_news_staging', '6-59/10 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy_news_staging(100,false);');

do $verify$ begin
 if has_function_privilege('authenticated','api_private.run_review_autonomy_news_staging(integer,boolean)','EXECUTE') then
  raise exception 'news staging autonomy is client-callable'; end if;
 if (api_private.run_review_autonomy_news_staging(5, true)->>'dry_run')::boolean is not true then
  raise exception 'news staging autonomy dry run failed'; end if;
end $verify$;
