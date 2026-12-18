-- News staging: owner's editorial decision on the last 11 stuck approved rows.
-- Owner decision 2026-12-18.
--
-- These rows were bulk-approved but held by the quality check, had no article,
-- and were not in the news-quality inbox, so nobody would ever decide them.
--
-- Rejected (7): podcast promos, show announcements and short episode notes.
--   373e9e5e CARAVAN Season 2 Update + Introducing: ROGUE RUNNERS
--   568fde23 Introducing: Remarkable Providences
--   4fd8fce6 Pride Month Announcements: New Merch, new episodes, new Homestead!
--   ec19c480 ANATHEMA: New Show Announcement & Call for Artists
--   1b3307bc 1.6 Wayfaring Stranger
--   88bd689a 1.7 God's Gonna Cut You Down
--   c6a0c341 1.10 Ring of Fire
--
-- Published (4): stories and an interview.
--   48df4772 NFL players are dressing 'gayer' ...
--   b6439a1d Has straight guy glute-maxxing ruined butts? ...
--   8d7052e6 Sibling Watchery: Drag Race All Stars S11 E3
--   4788bdee "Getting 'Bravo Dyke' Out There" w/ Kayla Kumari Upadhyaya
-- Each is committed through commit_news_staging_item (the single-row human
-- commit), then set the way an inbox approval sets it plus what an approval
-- alone cannot: quality_status 'passed', blocked reasons cleared and
-- seo_indexable true. news_enforce_seo_indexable only restores indexability
-- when no blocked reason remains, and these carried low_relevance /
-- advertorial / truncated_body / entity_links_pending_review flags. The
-- cleared reasons are kept under quality_decision.human_override.
--
-- Two of the four had a newsletter sign-up line ("Subscribe to our Newsletter
-- today") pasted mid-article, which guard_news_text_hygiene treats as dirty and
-- would demote straight back to review. That exact phrase is removed from the
-- staging text before commit; nothing else in the text changes.
set local lock_timeout = '5s';

create temp table _news_decisions (sid uuid primary key, decision text not null) on commit drop;
insert into _news_decisions
select s.id, d.decision
  from public.ingestion_staging s
  join (values ('373e9e5e','reject'), ('568fde23','reject'), ('4fd8fce6','reject'), ('ec19c480','reject'),
               ('1b3307bc','reject'), ('88bd689a','reject'), ('c6a0c341','reject'),
               ('48df4772','publish'), ('b6439a1d','publish'), ('8d7052e6','publish'), ('4788bdee','publish'))
       d(prefix, decision) on left(s.id::text, 8) = d.prefix
 where s.target_table = 'news_articles' and s.disposition = 'pending' and s.target_record_id is null
   and s.review_status in ('auto','approved') and s.ai_validation_status = 'approved';

insert into public.ingestion_events(staging_id, stage, new_status, actor, payload)
select s.id, 'editorial_decision', case d.decision when 'reject' then 'rejected' else 'approved' end,
       'migration:news_staging_editorial_decisions',
       jsonb_build_object('decision', d.decision, 'owner_decision', '2026-12-18',
                          'before', jsonb_build_object('disposition', s.disposition, 'error_message', s.error_message,
                                                       'quality_status', s.enriched_data->>'quality_status',
                                                       'blocked_reasons', s.enriched_data->'auto_publish_blocked_reasons'))
  from _news_decisions d join public.ingestion_staging s on s.id = d.sid;

update public.ingestion_staging s
   set disposition = 'rejected',
       error_message = 'editorial_rejected: podcast promo or episode note (owner decision 2026-12-18)',
       processed_at = now(), updated_at = now()
  from _news_decisions d
 where s.id = d.sid and d.decision = 'reject';

update public.ingestion_staging s
   set normalized_data = s.normalized_data
         || case when s.normalized_data ? 'content'
                 then jsonb_build_object('content', replace(s.normalized_data->>'content', 'Subscribe to our Newsletter today', '')) else '{}'::jsonb end
         || case when s.normalized_data ? 'description'
                 then jsonb_build_object('description', replace(s.normalized_data->>'description', 'Subscribe to our Newsletter today', '')) else '{}'::jsonb end
         || case when s.normalized_data ? 'excerpt'
                 then jsonb_build_object('excerpt', replace(s.normalized_data->>'excerpt', 'Subscribe to our Newsletter today', '')) else '{}'::jsonb end,
       updated_at = now()
  from _news_decisions d
 where s.id = d.sid and d.decision = 'publish'
   and (s.normalized_data->>'content' like '%Subscribe to our Newsletter today%'
        or s.normalized_data->>'description' like '%Subscribe to our Newsletter today%'
        or s.normalized_data->>'excerpt' like '%Subscribe to our Newsletter today%');

do $publish$
declare r record; v_article uuid; v_action text;
begin
  for r in select sid from _news_decisions where decision = 'publish' loop
    select c.article_id, c.action into v_article, v_action
      from public.commit_news_staging_item(r.sid, 'review:owner-decision-2026-12-18') c;
    if v_article is null or v_action not in ('inserted','updated') then
      raise exception 'publish: % committed as % (article %)', r.sid, v_action, v_article;
    end if;
    update public.news_articles a
       set quality_decision = coalesce(a.quality_decision, '{}'::jsonb) || jsonb_build_object('human_override', jsonb_build_object(
             'by', 'owner', 'at', now(), 'decision', 'publish',
             'from_quality_status', a.quality_status, 'cleared_blocked_reasons', to_jsonb(a.auto_publish_blocked_reasons))),
           quality_status = 'passed', auto_publish_blocked_reasons = '{}'::text[], seo_indexable = true,
           needs_attention = false, updated_at = now()
     where a.id = v_article;
  end loop;
end $publish$;

do $verify$
declare v_rej int; v_pub int; v_left int;
begin
  select count(*) into v_rej from _news_decisions d join public.ingestion_staging s on s.id = d.sid
   where d.decision = 'reject' and s.disposition = 'rejected';
  select count(*) into v_pub from _news_decisions d join public.ingestion_staging s on s.id = d.sid
    join public.news_articles a on a.id = s.target_record_id
   where d.decision = 'publish' and s.disposition in ('inserted','updated')
     and a.quality_status = 'passed' and a.seo_indexable;
  if v_rej <> (select count(*) from _news_decisions where decision = 'reject')
     or v_pub <> (select count(*) from _news_decisions where decision = 'publish') then
    raise exception 'editorial decisions not applied: % rejected, % published', v_rej, v_pub;
  end if;
  select count(*) into v_left from public.ingestion_staging s
   where s.target_table = 'news_articles' and s.disposition = 'pending' and s.target_record_id is null
     and s.review_status in ('auto','approved') and s.ai_validation_status = 'approved'
     and s.created_at < '2026-12-01';  -- fresh rows pass through this state normally
  if v_left <> 0 then raise exception '% old approved news rows still pending', v_left; end if;
end $verify$;
