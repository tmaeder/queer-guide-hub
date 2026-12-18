-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261218184511 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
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
end $verify$;;
