-- News staging: close approved re-fetches of articles that already exist.
-- Owner decision 2026-12-18.
--
-- 116 approved news staging rows sat uncommitted (oldest 2026-09-12). 105 of
-- them are later re-fetches of an article that was already published or
-- judged: in every case the article predates the row. commit_news_staging_batch
-- refuses them on purpose (RULE 2: re-committing would overwrite the live
-- article's quality verdict with the row's stale one), and nothing else ever
-- closes them. Almost all were approved by a bulk "high-confidence approve"
-- action, which clears the staging gate but is not a quality decision.
--
-- Each row is linked to its article and closed as 'skipped', the disposition
-- the pipeline already uses for a row whose article existed. The article is not
-- touched: its quality verdict and indexability stay exactly as they are
-- (at the time of writing 44 passed and indexable, 61 rejected or deindexed).
-- Every change writes an ingestion_events row with the prior values.
--
-- Not touched: the 11 approved rows with no article yet. The quality check
-- holds them for review and publishing them is an editorial decision.
set local lock_timeout = '5s';

create temp table _news_refetch on commit drop as
select distinct on (s.id) s.id sid, a.id aid, a.quality_status live_qs, a.seo_indexable live_idx,
       jsonb_build_object('disposition', s.disposition, 'error_message', s.error_message,
                          'target_record_id', s.target_record_id) before
  from public.ingestion_staging s
  join public.news_articles a
    on a.url = nullif(btrim(coalesce(s.normalized_data->>'url',
         case when jsonb_array_length(coalesce(s.normalized_data->'urls','[]'::jsonb)) > 0
              then s.normalized_data->'urls'->>0 end,
         s.normalized_data->'metadata'->>'url')), '')
 where s.target_table = 'news_articles' and s.target_record_id is null and s.disposition = 'pending'
   and s.review_status in ('auto','approved') and s.ai_validation_status = 'approved'
   and a.created_at < s.created_at
 order by s.id, a.created_at;

update public.ingestion_staging s
   set disposition = 'skipped', target_record_id = r.aid,
       error_message = 'article_exists: re-fetch of an article already published or judged; its live verdict is kept',
       updated_at = now()
  from _news_refetch r
 where s.id = r.sid and s.disposition = 'pending' and s.target_record_id is null;

insert into public.ingestion_events(staging_id, stage, new_status, actor, payload)
select r.sid, 'stall_resolution', 'skipped', 'migration:news_staging_refetch_link_existing',
       jsonb_build_object('policy', 'news_staging_refetch:v1', 'article_id', r.aid,
                          'live_quality_status', r.live_qs, 'live_seo_indexable', r.live_idx, 'before', r.before)
  from _news_refetch r;

do $verify$
declare v_left int; v_moved int;
begin
  -- P1 no approved pending row still points at an older existing article.
  select count(*) into v_left
    from public.ingestion_staging s
    join public.news_articles a
      on a.url = nullif(btrim(coalesce(s.normalized_data->>'url',
           case when jsonb_array_length(coalesce(s.normalized_data->'urls','[]'::jsonb)) > 0
                then s.normalized_data->'urls'->>0 end,
           s.normalized_data->'metadata'->>'url')), '')
   where s.target_table = 'news_articles' and s.target_record_id is null and s.disposition = 'pending'
     and s.review_status in ('auto','approved') and s.ai_validation_status = 'approved'
     and a.created_at < s.created_at;
  if v_left <> 0 then raise exception 'P1: % approved re-fetches still pending', v_left; end if;

  -- P2 no article changed: every linked article still has the verdict it had.
  select count(*) into v_moved from _news_refetch r join public.news_articles a on a.id = r.aid
   where a.quality_status is distinct from r.live_qs or a.seo_indexable is distinct from r.live_idx;
  if v_moved <> 0 then raise exception 'P2: % linked articles changed', v_moved; end if;
end $verify$;
