#!/usr/bin/env python3
"""Test identical-source deduplication without approving or mutating news."""
import os,re
from pathlib import Path
import subprocess,tempfile
ROOT=Path(__file__).resolve().parents[3]
PG=Path(os.environ.get('PG_BINDIR','/opt/homebrew/opt/postgresql@17/bin'))
schema="""
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema extensions;create extension pgcrypto with schema extensions;
create function auth.uid()returns uuid language sql as 'select null::uuid';
create function assert_admin_or_internal()returns void language sql as 'select';
create table admin_automations(slug text,enabled boolean);insert into admin_automations values('review_automatic_resolution',true);
create table content_revisions(source_table text,source_id uuid,actor_kind text);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table news_articles(id uuid primary key,url text unique,source_id uuid,published_at timestamptz,fingerprint text,
 content_hash text,media_type text default 'article',audio_url text,image_url text,duplicate_of_id uuid,
 quality_status text default 'passed',quality_decision jsonb,auto_publish_blocked_reasons text[]default '{}',
 content text default 'Keep cleaned catalogue body',title text default 'Cleaned headline',updated_at timestamptz default now(),
 archived_at timestamptz,last_quality_run_at timestamptz,seo_indexable boolean default false);
create table admin_review_cases(id uuid primary key,active boolean,item jsonb);
create table admin_review_automation_jobs(case_id uuid,status text,lease_expires_at timestamptz);
create table ingestion_staging(id uuid primary key,target_table text default 'news_articles',source_name text default 'rss-news',source_type text default 'rss-news',
 source_entity_id text,disposition text default 'pending',review_status text default 'pending_review',reviewed_by uuid,reviewed_at timestamptz,
 review_notes text,target_record_id uuid,dedup_status text default 'unique',dedup_match_id uuid,dedup_match_table text default 'news_articles',
 dedup_match_score numeric default 0,dedup_details jsonb default '{}',raw_data jsonb,normalized_data jsonb,enriched_data jsonb,
 created_at timestamptz default now(),updated_at timestamptz default now(),processed_at timestamptz);
create function news_compute_fingerprint(text,timestamptz,uuid,text)returns text language sql immutable as 'select md5($1||$2::text||$3::text||$4)';
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean)returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return '{"source_event_formats":{}}'::jsonb||jsonb_build_object('dry_run',p_dry_run,'existing',1);end$$;
insert into news_articles(id,url,source_id,published_at,image_url,quality_decision)
 select md5(n::text)::uuid,'https://publisher.test/story-'||n,md5('source')::uuid,'2026-10-01T12:00:00Z','https://publisher.test/cover.jpg',
 '{"shouldPublish":true,"isRelevant":true,"isSatire":false,"isAdvertorial":false,"needsManualReview":false,"confidence":0.9,"relevanceScore":0.9,"qualityScoreAfter":0.8}'from generate_series(1,32)n;
update news_articles set fingerprint=news_compute_fingerprint('Original headline',published_at,source_id,url),content_hash=encode(extensions.digest(convert_to('Original publisher body with enough content','UTF8'),'sha256'),'hex');
insert into ingestion_staging(id,raw_data,normalized_data,enriched_data)
 select id,jsonb_build_object('url',url,'title','Original headline','source_id',source_id,'published_at',published_at,'content','Original publisher body with enough content','image_url',image_url),
 jsonb_build_object('name','Original headline','urls',jsonb_build_array(url),'content','Original publisher body with enough content',
 'metadata',jsonb_build_object('url',url,'source_id',source_id,'published_at',published_at)),
 jsonb_build_object('quality_status','review','auto_publish_blocked_reasons',jsonb_build_array('low_relevance'),
 'quality_decision',quality_decision)from news_articles;
update ingestion_staging set reviewed_by=md5('human')::uuid where id=md5('2')::uuid;
update ingestion_staging set review_notes='Human note'where id=md5('3')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,needsManualReview}','true')where id=md5('4')::uuid;
update ingestion_staging set enriched_data=enriched_data||'{"manual_hold":"TRUE"}'where id=md5('5')::uuid;
update ingestion_staging set dedup_details='{"manual_hold":true}'where id=md5('6')::uuid;
insert into content_revisions values('ingestion_staging',md5('7')::uuid,'human');
update news_articles set quality_status='rejected'where id=md5('8')::uuid;
update news_articles set quality_decision=jsonb_set(quality_decision,'{confidence}','0.5')where id=md5('9')::uuid;
update news_articles set auto_publish_blocked_reasons=array['manual_review_requested']where id=md5('10')::uuid;
update news_articles set duplicate_of_id=md5('1')::uuid where id=md5('11')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{content}','"New source content requires a new quality decision"')where id=md5('12')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{content}','"Newly extracted source content must be retained for review"')where id=md5('13')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{title}','"Different headline"')where id=md5('14')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{source_id}','"bad"')where id=md5('15')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{published_at}','"bad"')where id=md5('16')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{metadata,published_at}','"2026-10-02T12:00:00Z"')where id=md5('17')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{urls}','["https://publisher.test/story-18","https://publisher.test/other"]')where id=md5('18')::uuid;
update ingestion_staging set raw_data=raw_data||'{"audio_url":"https://publisher.test/new.mp3"}'where id=md5('19')::uuid;
update ingestion_staging set raw_data=raw_data||'{"image_url":"https://publisher.test/new.jpg"}'where id=md5('20')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,isAdvertorial}','true')where id=md5('21')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{auto_publish_blocked_reasons}','["entity_links_pending_review"]')where id=md5('22')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,isSatire}','true')where id=md5('23')::uuid;
update ingestion_staging set target_record_id=md5('1')::uuid where id=md5('24')::uuid;
update ingestion_staging set dedup_status='merge_candidate',dedup_match_id=md5('1')::uuid where id=md5('25')::uuid;
update ingestion_staging set enriched_data=enriched_data||'{"manual_review_required":true}'where id=md5('26')::uuid;
update ingestion_staging set dedup_match_score=0.5 where id=md5('27')::uuid;
update ingestion_staging set review_status='approved'where id=md5('28')::uuid;
update ingestion_staging set dedup_details='[]'where id=md5('29')::uuid;
update news_articles set quality_decision=jsonb_set(quality_decision,'{needsManualReview}','true')where id=md5('30')::uuid;
update ingestion_staging set dedup_match_table='events'where id=md5('31')::uuid;
update ingestion_staging set enriched_data=enriched_data||'{"review_source_text_recovery":{"status":"running"}}'where id=md5('32')::uuid;
create table before_stages as select id,to_jsonb(s)value from ingestion_staging s;
create table before_articles as select id,to_jsonb(n)value from news_articles n;
"""
checks="""
do $$declare r jsonb;begin
 r:=api_private.reconcile_exact_news_source_duplicates(100,true);if(r->>'duplicate_sources')::int<>1 then raise exception 'Wrong dry candidates %',r;end if;
 if exists(select 1 from admin_review_repairs)or exists(select 1 from ingestion_staging s join before_stages b using(id)where to_jsonb(s)<>b.value)then raise exception 'Dry wrote';end if;
 r:=api_private.reconcile_exact_news_source_duplicates(0,false);if(r->>'duplicate_sources')::int<>0 then raise exception 'Zero batch';end if;
 update admin_automations set enabled=false;r:=api_private.reconcile_exact_news_source_duplicates(100,false);if r->>'skipped'<>'paused'then raise exception 'Pause';end if;update admin_automations set enabled=true;
 if has_function_privilege('authenticated','api_private.reconcile_exact_news_source_duplicates(integer,boolean)','execute')then raise exception 'Browser access';end if;
 r:=api_private.run_review_automatic_resolution(100,false);if(r#>>'{exact_news_source_duplicates,duplicate_sources}')::int<>1 or not(r?'source_event_formats')then raise exception 'Hook composition %',r;end if;
 if exists(select 1 from before_articles b join news_articles n using(id)where b.value<>to_jsonb(n))then raise exception 'Catalogue changed';end if;
 if exists(select 1 from before_stages b join ingestion_staging s using(id)where s.id<>md5('1')::uuid and b.value<>to_jsonb(s))then raise exception 'Refused source changed';end if;
 if not exists(select 1 from ingestion_staging where id=md5('1')::uuid and disposition='skipped'and review_status='pending_review'and dedup_status='duplicate'and target_record_id=id and reviewed_by is null and reviewed_at is null and enriched_data=(select value->'enriched_data'from before_stages where id=md5('1')::uuid))then raise exception 'Wrong disposition or verdict mutation';end if;
 if(select count(*)from admin_review_repairs)<>1 then raise exception 'Audit missing';end if;
 r:=api_private.reconcile_exact_news_source_duplicates(100,false);if(r->>'duplicate_sources')::int<>0 or(select count(*)from admin_review_repairs)<>1 then raise exception 'Not idempotent';end if;
end$$;
"""
repeat_checks="""
insert into news_articles(id,url,source_id)
 values(md5('sentidog article')::uuid,'https://www.sentidog.com/2026/10/14/story',md5('source')::uuid);
insert into ingestion_staging(id,source_entity_id,raw_data,enriched_data)
 select md5('sentidog '||n)::uuid,url,
  jsonb_build_object('url',url,'title','Headline','source_id',md5('source')::uuid,
   'content','This is a complete original RSS capture of more than fifty characters.'),
  '{"auto_publish_blocked_reasons":["manual_review_requested","low_confidence"],
    "quality_decision":{"isAdvertorial":false,"isSatire":false,"needsManualReview":true,"warnings":[]}}'
 from generate_series(14,21)n
 cross join lateral (select 'https://www.sentidog.com/2026/10/'||n||'/story' as url) x;
update ingestion_staging set disposition='inserted',review_status='auto',target_record_id=md5('sentidog article')::uuid
 where id=md5('sentidog 14')::uuid;
update ingestion_staging set enriched_data=enriched_data||'{"manual_hold":true}' where id=md5('sentidog 16')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{content}','"Different body with more than fifty characters of unique material."')
 where id=md5('sentidog 17')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,warnings}','["Potential paywall"]')
 where id=md5('sentidog 18')::uuid;
insert into content_revisions values('ingestion_staging',md5('sentidog 19')::uuid,'human');
update ingestion_staging set dedup_status='merge_candidate',dedup_match_id=md5('sentidog article')::uuid where id=md5('sentidog 20')::uuid;
update ingestion_staging set dedup_status='merge_candidate',dedup_match_id=md5('other article')::uuid where id=md5('sentidog 21')::uuid;
insert into ingestion_staging(id,source_entity_id,raw_data,enriched_data,disposition,review_status,target_record_id)
 select md5('repeat ambiguity '||n)::uuid,url,
  jsonb_set(jsonb_set(raw_data,'{url}',to_jsonb(url)),'{content}',to_jsonb('Another complete original RSS capture of more than fifty characters.'::text)),
  enriched_data,case when n=24 then 'pending' else 'inserted' end,
  case when n=24 then 'pending_review' else 'auto' end,
  case when n=24 then null else md5('sentidog article')::uuid end
 from ingestion_staging cross join generate_series(22,24)n
 cross join lateral (select 'https://www.sentidog.com/2026/10/'||n||'/ambiguous' as url) x
 where id=md5('sentidog 15')::uuid;
create table repeat_before_stages as select id,to_jsonb(s) value from ingestion_staging s;
create table repeat_before_articles as select id,to_jsonb(a) value from news_articles a;
do $$declare r jsonb;begin
 r:=api_private.run_review_automatic_resolution(100,true);
 if (r#>>'{sentidog_repeat_captures,duplicate_sources}')::int<>2 or not(r?'exact_news_source_duplicates')
 then raise exception 'Wrong dry candidates or hook composition %',r;end if;
 if exists(select 1 from ingestion_staging s join repeat_before_stages b using(id) where to_jsonb(s)<>b.value)
 then raise exception 'Repeat dry run wrote';end if;
 if has_function_privilege('authenticated','api_private.reconcile_sentidog_repeat_captures(integer,boolean)','execute')
 then raise exception 'Repeat function browser access';end if;
 r:=api_private.run_review_automatic_resolution(100,false);
 if (r#>>'{sentidog_repeat_captures,duplicate_sources}')::int<>2 then raise exception 'Repeat apply %',r;end if;
 if (select count(*) from ingestion_staging s join repeat_before_stages b using(id)
  where s.id in(md5('sentidog 15')::uuid,md5('sentidog 20')::uuid)
   and s.disposition='skipped' and s.dedup_status='duplicate' and s.dedup_match_id=md5('sentidog article')::uuid
   and s.enriched_data=b.value->'enriched_data' and s.raw_data=b.value->'raw_data')<>2
 then raise exception 'Repeat disposition or evidence incorrect';end if;
 if exists(select 1 from ingestion_staging s join repeat_before_stages b using(id)
  where s.id not in(md5('sentidog 15')::uuid,md5('sentidog 20')::uuid) and to_jsonb(s)<>b.value)
 then raise exception 'Ineligible repeat changed';end if;
 if exists(select 1 from news_articles a join repeat_before_articles b using(id) where to_jsonb(a)<>b.value)
 then raise exception 'Repeat repair changed catalogue';end if;
 if (select count(*) from admin_review_repairs where reason='sentidog_exact_date_path_duplicate:v3')<>2
 then raise exception 'Repeat audit missing';end if;
 r:=api_private.reconcile_sentidog_repeat_captures(100,false);
 if (r->>'duplicate_sources')::int<>0 then raise exception 'Repeat repair not idempotent';end if;
end$$;
"""
repeat_migration=ROOT/'supabase/migrations/99991793933500_review_sentidog_repeat_captures.sql'
podcast_checks="""
insert into news_articles(id,url,source_id,published_at,image_url,quality_decision,media_type,audio_url)
 select md5('podcast-'||n)::uuid,'https://publisher.test/episode-'||n,source_id,published_at,image_url,
 quality_decision,'podcast','https://publisher.test/enclosure-'||n||'.mp3'
 from news_articles cross join generate_series(1,6)n where id=md5('1')::uuid;
update news_articles set fingerprint=news_compute_fingerprint('Publisher episode',published_at,source_id,url),
 content_hash=encode(extensions.digest(convert_to('Original episode notes with enough content','UTF8'),'sha256'),'hex')
 where media_type='podcast';
insert into ingestion_staging(id,raw_data,normalized_data,enriched_data)
 select id,jsonb_build_object('url',url,'title','Publisher episode','source_id',source_id,'published_at',published_at,
 'content','Original episode notes with enough content','image_url',image_url,'media_type','podcast','audio_url',audio_url),
 jsonb_build_object('name','Publisher episode','urls',jsonb_build_array(url),'description','Original episode notes with enough content',
 'metadata',jsonb_build_object('url',url,'source_id',source_id,'published_at',published_at,'media_type','podcast','audio_url',audio_url)),
 jsonb_build_object('quality_status','review','auto_publish_blocked_reasons',jsonb_build_array('low_relevance','manual_review_requested'),
 'quality_decision',quality_decision||'{"needsManualReview":true,"isRelevant":false,"shouldPublish":false}'::jsonb)
 from news_articles where media_type='podcast';
update ingestion_staging set enriched_data=enriched_data||'{"manual_hold":true}'where id=md5('podcast-2')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{auto_publish_blocked_reasons}',
 '["low_relevance","manual_review_requested","entity_links_pending_review"]')where id=md5('podcast-3')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{audio_url}','"https://publisher.test/changed.mp3"')where id=md5('podcast-4')::uuid;
update ingestion_staging set normalized_data=normalized_data||'{"content":"New publisher notes require a separate verdict."}'
 where id=md5('podcast-5')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{auto_publish_blocked_reasons}',
 '["manual_review_requested"]')where id=md5('podcast-6')::uuid;
create table before_podcasts as select id,to_jsonb(n)value from news_articles n where media_type='podcast';
create table before_podcast_stages as select s.id,to_jsonb(s)value from ingestion_staging s join before_podcasts p using(id);
do $$
declare r jsonb;
begin
 r:=api_private.reconcile_exact_news_source_duplicates(100,true);
 if r->'staging_ids'<>jsonb_build_array(md5('podcast-1')::uuid) then raise exception 'Wrong podcast candidates %',r;end if;
 r:=api_private.run_review_automatic_resolution(100,false);
 if r#>'{exact_news_source_duplicates,staging_ids}'<>jsonb_build_array(md5('podcast-1')::uuid)
 then raise exception 'Wrong automatic podcast disposition %',r;end if;
 if exists(select 1 from before_podcasts b join news_articles n using(id)where b.value<>to_jsonb(n))
 then raise exception 'Published episode changed';end if;
 if exists(select 1 from before_podcast_stages b join ingestion_staging s using(id)
  where s.id<>md5('podcast-1')::uuid and b.value<>to_jsonb(s))
 then raise exception 'Refused podcast capture changed';end if;
 if not exists(select 1 from ingestion_staging s join before_podcast_stages b using(id)
  where s.id=md5('podcast-1')::uuid and s.disposition='skipped' and s.review_status='pending_review'
   and s.dedup_status='duplicate' and s.reviewed_by is null and s.enriched_data=b.value->'enriched_data')
 then raise exception 'Podcast verdict changed or duplicate was not cleared';end if;
 r:=api_private.reconcile_exact_news_source_duplicates(100,false);
 if (r->>'duplicate_sources')::integer<>0 then raise exception 'Podcast disposition was not idempotent';end if;
end $$;
"""
technical_checks="""
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{auto_publish_blocked_reasons}',
 '["truncated_body","image_unusable"]') where id in (md5('podcast-2')::uuid,md5('podcast-3')::uuid,md5('podcast-6')::uuid);
update news_articles set auto_publish_blocked_reasons=array['truncated_body'] where id=md5('podcast-6')::uuid;
update news_articles set archived_at=now() where id=md5('podcast-3')::uuid;
create table technical_before_articles as select id,to_jsonb(n)value from news_articles n where media_type='podcast';
create table technical_before_stages as select s.id,to_jsonb(s)value from ingestion_staging s join technical_before_articles p using(id);
do $$
declare r jsonb;
begin
 r:=api_private.reconcile_exact_news_source_duplicates(100,true);
 if r->'staging_ids'<>jsonb_build_array(md5('podcast-6')::uuid)
 then raise exception 'Technical duplicate candidates %',r;end if;
 r:=api_private.run_review_automatic_resolution(100,false);
 if r#>'{exact_news_source_duplicates,staging_ids}'<>jsonb_build_array(md5('podcast-6')::uuid)
 then raise exception 'Technical duplicate disposition %',r;end if;
 if exists(select 1 from technical_before_articles b join news_articles n using(id) where b.value<>to_jsonb(n))
 then raise exception 'Canonical episode or its flags changed';end if;
 if exists(select 1 from technical_before_stages b join ingestion_staging s using(id)
  where s.id<>md5('podcast-6')::uuid and b.value<>to_jsonb(s))
 then raise exception 'Protected or changed capture was modified';end if;
end $$;
"""
original_capture_checks="""
insert into news_articles(id,url,source_id,published_at,image_url,quality_decision,media_type,audio_url,
 last_quality_run_at,quality_status,auto_publish_blocked_reasons)
 select md5('capture-'||n)::uuid,'https://publisher.test/capture-'||n,source_id,published_at,image_url,
 quality_decision||case when n=2 then '{"shouldPublish":false,"isRelevant":false}'::jsonb else '{}'::jsonb end,
 'podcast','https://publisher.test/capture-'||n||'.mp3',now(),
 case when n=2 then 'rejected' else 'passed' end,array['truncated_body']
 from news_articles cross join generate_series(1,8)n where id=md5('1')::uuid;
update news_articles set fingerprint=news_compute_fingerprint('Original capture',published_at,source_id,url),
 content_hash=encode(extensions.digest(convert_to('The original RSS notes have enough content.','UTF8'),'sha256'),'hex')
 where url like 'https://publisher.test/capture-%';
insert into ingestion_staging(id,source_entity_id,raw_data,normalized_data,enriched_data)
 select id,url,jsonb_build_object('url',url,'title','Original capture','source_id',source_id,
 'published_at',published_at,'content','The original RSS notes have enough content.',
 'image_url',image_url,'media_type','podcast','audio_url',audio_url),
 jsonb_build_object('name','Original capture','urls',jsonb_build_array(url),
 'description','The original RSS notes have enough content.','content','Captured page chrome and show recommendations.',
 'extraction_meta','{"method":"worker:fetch","applied":true}'::jsonb,
 'metadata',jsonb_build_object('url',url,'source_id',source_id,'published_at',published_at,
 'media_type','podcast','audio_url',audio_url,'excerpt','The original RSS notes have enough content.')),
 jsonb_build_object('quality_status','review','auto_publish_blocked_reasons','["low_quality","truncated_body"]'::jsonb,
 'quality_decision',quality_decision) from news_articles where url like 'https://publisher.test/capture-%';
update ingestion_staging set normalized_data=normalized_data-'extraction_meta' where id=md5('capture-3')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{audio_url}','"https://publisher.test/alternate.mp3"')
 where id=md5('capture-4')::uuid;
update news_articles set archived_at=now() where id=md5('capture-5')::uuid;
update ingestion_staging set enriched_data=enriched_data||'{"manual_hold":true}' where id=md5('capture-6')::uuid;
insert into admin_review_cases values(md5('active case')::uuid,true,
 jsonb_build_object('id',md5('capture-7')::uuid,'queue_type','staging'));
insert into admin_review_automation_jobs values(md5('active case')::uuid,'running',now()+interval '2 minutes');
update ingestion_staging set raw_data=jsonb_set(raw_data,'{content}','"New notes from the publisher."')
 where id=md5('capture-8')::uuid;
create table capture_before_articles as select id,to_jsonb(n)value from news_articles n where url like 'https://publisher.test/capture-%';
create table capture_before_stages as select s.id,to_jsonb(s)value from ingestion_staging s join capture_before_articles p using(id);
do $$
declare r jsonb; expected jsonb:=jsonb_build_array(md5('capture-1')::uuid,md5('capture-2')::uuid);
begin
 r:=api_private.reconcile_exact_news_source_duplicates(100,true);
 if not (r->'staging_ids' @> expected and r->'staging_ids' <@ expected) then raise exception 'Original capture candidates %',r;end if;
 r:=api_private.run_review_automatic_resolution(100,false);
 if not (r#>'{exact_news_source_duplicates,staging_ids}' @> expected and r#>'{exact_news_source_duplicates,staging_ids}' <@ expected)
 then raise exception 'Original capture disposition %',r;end if;
 if exists(select 1 from capture_before_articles b join news_articles n using(id) where b.value<>to_jsonb(n))
 then raise exception 'Canonical podcast was modified';end if;
 if exists(select 1 from capture_before_stages b join ingestion_staging s using(id)
  where (expected @> jsonb_build_array(s.id) and (s.disposition<>'skipped' or s.enriched_data<>b.value->'enriched_data'))
     or (not expected @> jsonb_build_array(s.id) and b.value<>to_jsonb(s)))
 then raise exception 'Protected source was changed or duplicate was not retired';end if;
 r:=api_private.reconcile_exact_news_source_duplicates(100,false);
 if (r->>'duplicate_sources')::int<>0 then raise exception 'Original capture cleanup is not idempotent';end if;
end $$;
"""
covered_checks="""
insert into news_articles(id,url,source_id,published_at,image_url,quality_decision,media_type,audio_url,
  last_quality_run_at,seo_indexable,content)
 select md5('covered-'||n)::uuid,
   case when n=8 then 'https://publisher.test/' when n=9 then 'https://publisher.test/covered-9#fragment'
     else 'https://publisher.test/covered-'||n||'/' end,
   source_id,published_at,'https://publisher.test/approved-cover.jpg',quality_decision,'podcast',
   'https://publisher.test/audio-'||n||'.mp3',now(),true,
   'Intro. The episode notes provide a specific description of the conversation that is already in the catalogue. More context.'
 from news_articles cross join generate_series(1,10)n where id=md5('1')::uuid;
update news_articles set fingerprint=news_compute_fingerprint('Episode headline',published_at,source_id,url),
 content_hash=encode(extensions.digest(convert_to(content,'UTF8'),'sha256'),'hex')
 where id in(select md5('covered-'||n)::uuid from generate_series(1,10)n);
insert into ingestion_staging(id,source_entity_id,raw_data,normalized_data,enriched_data)
 select n.id,n.url,jsonb_build_object('url',n.url,'title','Episode headline','source_id',n.source_id,
   'published_at',n.published_at,'content',body.text,'image_url',n.image_url,'media_type','podcast','audio_url',n.audio_url),
   jsonb_build_object('name','Episode headline','urls',jsonb_build_array(n.url),'description',body.text,
    'content','The episode notes provide a specific description of the conversation that is already in the catalogue.',
    'metadata',jsonb_build_object('url',n.url,'source_id',n.source_id,'published_at',n.published_at,
      'media_type','podcast','audio_url',n.audio_url,'excerpt',body.text)),
   jsonb_build_object('quality_status','review','auto_publish_blocked_reasons','["truncated_body"]'::jsonb,
     'quality_decision',n.quality_decision)
 from news_articles n cross join lateral (
   select case when n.id=md5('covered-3')::uuid then n.content else
   'The episode notes provide a specific description of the conversation that is already in the catalogue.' end text
 ) body where n.id in(select md5('covered-'||m)::uuid from generate_series(1,10)m);
update ingestion_staging set raw_data=jsonb_set(raw_data,'{image_url}','"https://publisher.test/show-cover.jpg"')
 where id in(md5('covered-2')::uuid,md5('covered-4')::uuid);
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{auto_publish_blocked_reasons}','["image_unusable"]')
 where id=md5('covered-2')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{content}', '"New reporting omitted from the saved episode."')
 where id=md5('covered-5')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{audio_url}','"https://publisher.test/different.mp3"')
 where id=md5('covered-6')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,needsManualReview}','true')
 where id=md5('covered-7')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{content}',raw_data->'content')
 where id=md5('covered-3')::uuid;
update news_articles set seo_indexable=false where id=md5('covered-10')::uuid;
create table covered_before_articles as select n.id,to_jsonb(n) value from news_articles n
 where n.id in(select md5('covered-'||m)::uuid from generate_series(1,10)m);
create table covered_before_stages as select s.id,to_jsonb(s) value from ingestion_staging s join covered_before_articles b using(id);
do $test$
declare result jsonb; expected jsonb:=jsonb_build_array(md5('covered-1')::uuid,md5('covered-2')::uuid,md5('covered-3')::uuid);
begin
 result:=api_private.reconcile_exact_news_source_duplicates(100,true);
 if not (result->'staging_ids' @> expected and result->'staging_ids' <@ expected)
 then raise exception 'Covered replay dry run %',result;end if;
 result:=api_private.run_review_automatic_resolution(100,false);
 if not (result#>'{exact_news_source_duplicates,staging_ids}' @> expected and result#>'{exact_news_source_duplicates,staging_ids}' <@ expected)
 then raise exception 'Covered replay sweep %',result;end if;
 if (select count(*) from admin_review_repairs where reason='covered_podcast_source_duplicate:v1')<>2
 then raise exception 'Missing covered replay audit';end if;
 if exists(select 1 from covered_before_articles b join news_articles n using(id) where b.value<>to_jsonb(n))
 or exists(select 1 from covered_before_stages b join ingestion_staging s using(id)
  where (expected @> jsonb_build_array(s.id) and (s.disposition<>'skipped' or s.enriched_data<>b.value->'enriched_data'))
     or (not expected @> jsonb_build_array(s.id) and b.value<>to_jsonb(s)))
 then raise exception 'Episode, evidence or protected staging row changed';end if;
 if (api_private.reconcile_exact_news_source_duplicates(100,false)->>'duplicate_sources')::int<>0
 then raise exception 'Covered replay cleanup is not idempotent';end if;
end $test$;
"""
venue_checks = """
alter table ingestion_staging add column entity_type text;
alter table ingestion_staging add column pipeline_run_id uuid;
create function api_private.ingestion_run_is_live(uuid) returns boolean language sql stable as 'select coalesce($1=md5(''live-run'')::uuid,false)';
create table venues(id uuid primary key,name text,duplicate_of_id uuid,closed_at timestamptz,
 description text default 'Preserve reviewed canonical prose',visibility text default 'private',updated_at timestamptz default now());
create table venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_entity_id text,source_url text,payload jsonb,payload_hash text);
create table api_private.ingestion_domain_queue(staging_id uuid,lease_expires_at timestamptz);
create table api_private.review_source_verification_leases(case_id uuid,lease_expires_at timestamptz);
insert into venues(id,name) select md5('venue-'||n)::uuid,'Example '||n from generate_series(1,43)n;
insert into ingestion_staging(id,target_table,source_name,source_type,entity_type,source_entity_id,dedup_status,dedup_match_table,raw_data,normalized_data)
select md5('venue-stage-'||n)::uuid,'venues','spartacus','spartacus','venue',(1000+n)::text,'pending',null,
 jsonb_build_object('id',(1000+n)::text,'name','Example '||n,'lat',51.2,'lng',3.2,
 'url',url,'marker','restaurants','vertical','goingout','city_slug','brugge','region_slug',null,
 'country_name','Belgium','country_slug','belgium'),
 jsonb_build_object('name','Example '||n,'tags',jsonb_build_array('queer-friendly'),'category','restaurant',
 'location',jsonb_build_object('lat',51.2,'lng',3.2,'city','brugge','country','Belgium'),
 'sourceId',(1000+n)::text,'sourceName','spartacus','entityType','venue','urls',jsonb_build_array(url),
 'metadata',jsonb_build_object('id',(1000+n)::text,'url',url,'marker','restaurants','vertical','goingout',
 'city_slug','brugge','data_source','spartacus','region_slug',null,'country_slug','belgium'))
from generate_series(1,43)n cross join lateral(select 'https://spartacus.gayguide.travel/goingout/belgium/brugge/'||(1000+n)||'_Example' url) u;
insert into venue_sources
select md5('venue-source-'||n)::uuid,md5('venue-'||n)::uuid,'spartacus',s.source_entity_id,s.raw_data->>'url',
 jsonb_build_object('raw',jsonb_build_object('url',s.raw_data->>'url','source','spartacus'),
 'normalized',s.normalized_data||jsonb_build_object('description','Already captured detail text',
 'contacts',jsonb_build_object('website','https://venue.example/'),
 'location',(s.normalized_data->'location')||'{"city":"Brugge","country":"BE","address":"Keep canonical address"}')),
 repeat('a',64)
from generate_series(1,43)n join ingestion_staging s on s.id=md5('venue-stage-'||n)::uuid;
update ingestion_staging set reviewed_by=md5('human')::uuid where id=md5('venue-stage-3')::uuid;
update ingestion_staging set reviewed_at=now() where id=md5('venue-stage-4')::uuid;
update ingestion_staging set review_notes='Retain for review' where id=md5('venue-stage-5')::uuid;
insert into content_revisions values('ingestion_staging',md5('venue-stage-6')::uuid,'human');
update ingestion_staging set enriched_data='{"manual_hold":true}' where id=md5('venue-stage-7')::uuid;
update ingestion_staging set dedup_details='{"manual_hold":true}' where id=md5('venue-stage-8')::uuid;
update ingestion_staging set dedup_match_id=md5('other')::uuid where id=md5('venue-stage-9')::uuid;
update ingestion_staging set target_record_id=md5('other')::uuid where id=md5('venue-stage-10')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{name}','"Changed name"') where id=md5('venue-stage-11')::uuid;
update venue_sources set payload=jsonb_set(payload,'{normalized,category}','"bar"') where id=md5('venue-source-12')::uuid;
update venue_sources set payload=jsonb_set(payload,'{normalized,location,lat}','52') where id=md5('venue-source-13')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{lng}','4') where id=md5('venue-stage-14')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{urls}','["https://evil.example/"]') where id=md5('venue-stage-15')::uuid;
update venue_sources set source_url='https://evil.example/1016_Example' where id=md5('venue-source-16')::uuid;
update venue_sources set payload_hash='unverified' where id=md5('venue-source-17')::uuid;
update venue_sources set payload=jsonb_set(payload,'{raw,source}','"other"') where id=md5('venue-source-18')::uuid;
update venue_sources set payload=jsonb_set(payload,'{normalized,metadata,id}','"other"') where id=md5('venue-source-19')::uuid;
update ingestion_staging set normalized_data=normalized_data||'{"description":"New substantive content"}' where id=md5('venue-stage-20')::uuid;
update ingestion_staging set raw_data=raw_data||'{"description":"New substantive content"}' where id=md5('venue-stage-21')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,address}','"New address"') where id=md5('venue-stage-22')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{metadata,manual_hold}','true') where id=md5('venue-stage-23')::uuid;
update venue_sources set payload=jsonb_set(payload,'{normalized,metadata,manual_hold}','true') where id=md5('venue-source-23')::uuid;
update ingestion_staging set source_entity_id='1025' where id=md5('venue-stage-24')::uuid;
update ingestion_staging set source_type='user-submission' where id=md5('venue-stage-25')::uuid;
update ingestion_staging set entity_type='event' where id=md5('venue-stage-26')::uuid;
update venues set closed_at=now() where id=md5('venue-27')::uuid;
update venues set duplicate_of_id=md5('venue-1')::uuid where id=md5('venue-28')::uuid;
insert into venue_sources select md5('ambiguous-source')::uuid,md5('venue-1')::uuid,source_slug,source_entity_id,source_url,payload,payload_hash from venue_sources where id=md5('venue-source-29')::uuid;
insert into api_private.ingestion_domain_queue values(md5('venue-stage-30')::uuid,now()+interval '5 minutes');
insert into admin_review_cases values(md5('venue-case-31')::uuid,true,jsonb_build_object('queue_type','staging','id',md5('venue-stage-31')::uuid));
insert into admin_review_automation_jobs values(md5('venue-case-31')::uuid,'running',now()+interval '5 minutes');
insert into admin_review_cases values(md5('venue-case-32')::uuid,true,jsonb_build_object('queue_type','staging','id',md5('venue-stage-32')::uuid));
insert into api_private.review_source_verification_leases values(md5('venue-case-32')::uuid,now()+interval '5 minutes');
update ingestion_staging set dedup_status='merge_candidate' where id=md5('venue-stage-33')::uuid;
update ingestion_staging set dedup_match_score=0.5 where id=md5('venue-stage-34')::uuid;
update ingestion_staging set dedup_match_table='events' where id=md5('venue-stage-35')::uuid;
update ingestion_staging set review_status='approved' where id=md5('venue-stage-36')::uuid;
update ingestion_staging set disposition='rejected' where id=md5('venue-stage-37')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{lat}','"invalid"') where id=md5('venue-stage-38')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{sourceId}','"wrong"') where id=md5('venue-stage-39')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,city}','"Other city"') where id=md5('venue-stage-40')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{tags}','["new-claim"]') where id=md5('venue-stage-41')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{url}','"https://evil.example/"') where id=md5('venue-stage-42')::uuid;
update ingestion_staging set pipeline_run_id=md5('live-run')::uuid where id=md5('venue-stage-43')::uuid;
insert into api_private.ingestion_domain_queue values(md5('venue-stage-2')::uuid,now()-interval '1 minute');
create table venue_before as select id,to_jsonb(v) value from venues v;
create table venue_source_before as select id,to_jsonb(v) value from venue_sources v;
create table venue_stage_before as select id,to_jsonb(s) value from ingestion_staging s where source_name='spartacus';
do $test$ declare result jsonb;begin
 if has_function_privilege('authenticated','api_private.reconcile_covered_venue_source_duplicates(integer,boolean)','execute')
 or has_function_privilege('anon','api_private.reconcile_covered_venue_source_duplicates(integer,boolean)','execute')
 then raise exception 'Browser source deduplication access';end if;
 result:=api_private.reconcile_covered_venue_source_duplicates(100,true);
 if (result->>'duplicate_sources')::int<>2 then raise exception 'Covered venue eligibility %',result;end if;
 if exists(select 1 from venue_stage_before b join ingestion_staging s using(id) where b.value is distinct from to_jsonb(s))
 then raise exception 'Covered venue dry run wrote';end if;
 result:=api_private.reconcile_covered_venue_source_duplicates(0,false);
 if (result->>'duplicate_sources')::int<>0 then raise exception 'Covered venue zero batch';end if;
 update admin_automations set enabled=false;
 result:=api_private.reconcile_covered_venue_source_duplicates(100,false);
 if result->>'skipped'<>'paused' then raise exception 'Covered venue pause';end if;
 update admin_automations set enabled=true;
 result:=api_private.run_review_automatic_resolution(1,false);
 if (result#>>'{covered_venue_source_duplicates,duplicate_sources}')::int<>1 then raise exception 'Covered venue scheduled bound %',result;end if;
 result:=api_private.run_review_automatic_resolution(100,false);
 if (result#>>'{covered_venue_source_duplicates,duplicate_sources}')::int<>1 then raise exception 'Covered venue scheduled remainder %',result;end if;
 if (select count(*) from admin_review_repairs where reason='covered_venue_source_duplicate:v1')<>2 then raise exception 'Missing covered venue audit';end if;
 if exists(select 1 from venue_before b join venues v using(id) where b.value is distinct from to_jsonb(v))
 or exists(select 1 from venue_source_before b join venue_sources v using(id) where b.value is distinct from to_jsonb(v))
 then raise exception 'Canonical venue or saved publisher evidence changed';end if;
 if exists(select 1 from venue_stage_before b join ingestion_staging s using(id)
 where (s.id not in(md5('venue-stage-1')::uuid,md5('venue-stage-2')::uuid) and b.value is distinct from to_jsonb(s))
 or (s.id in(md5('venue-stage-1')::uuid,md5('venue-stage-2')::uuid) and (
  s.disposition<>'skipped' or s.target_record_id is null or s.dedup_status<>'duplicate'
  or s.review_status is distinct from b.value->>'review_status' or s.reviewed_by is not null or s.reviewed_at is not null
  or s.normalized_data is distinct from b.value->'normalized_data' or s.raw_data is distinct from b.value->'raw_data'
  or to_jsonb(s)->'enriched_data' is distinct from b.value->'enriched_data')))
 then raise exception 'Protected stage or unsupported candidate changed';end if;
 result:=api_private.reconcile_covered_venue_source_duplicates(100,false);
 if (result->>'duplicate_sources')::int<>0 then raise exception 'Covered venue replay not idempotent';end if;
end $test$;
"""
classified_venue_setup = """
alter table ingestion_staging add column ai_validation_status text default 'approved';
alter table ingestion_staging add column ai_validation_result jsonb default '{"errors":[]}';
alter table venues add column latitude numeric;
alter table venues add column longitude numeric;
alter table venues add column country text;
create function city_canonical_key(text) returns text language sql immutable as 'select lower($1)';
create table automation_accuracy_rules(reason text primary key,verifier text);
create table automation_rule_pauses(reason text primary key);
"""
classified_venue_checks = """
insert into venues(id,name,latitude,longitude,country)
 select md5('venue-'||n)::uuid,'Example '||n,51.2,3.2,'BE' from generate_series(44,65)n;
insert into ingestion_staging(id,target_table,source_name,source_type,entity_type,source_entity_id,
 dedup_status,dedup_match_id,dedup_match_table,dedup_match_score,dedup_details,enriched_data,
 reviewed_at,review_notes,raw_data,normalized_data)
select md5('venue-stage-'||n)::uuid,'venues','spartacus','spartacus','venue',(1000+n)::text,
 'duplicate',md5('venue-'||n)::uuid,'venues',1,'{"match_type":"name_proximity","guards_fired":["geo>250m"]}',
 '{"review_reason":"low_confidence"}',now(),'auto-autonomy:v1 approved: validation passed with warnings only',
 replace(replace(replace(t.raw_data::text,'1001',(1000+n)::text),'Example 1','Example '||n),'brugge','brugge-center')::jsonb,
 jsonb_set(replace(replace(replace(t.normalized_data::text,'1001',(1000+n)::text),'Example 1','Example '||n),'brugge','brugge-center')::jsonb,
 '{location,city}','"brugge center"')
from generate_series(44,65)n cross join ingestion_staging t where t.id=md5('venue-stage-1')::uuid;
insert into venue_sources
 select md5('venue-source-'||n)::uuid,v.id,'spartacus',s.source_entity_id,s.raw_data->>'url',
 jsonb_build_object('raw',jsonb_build_object('url',s.raw_data->>'url','source','spartacus'),
 'normalized',s.normalized_data||jsonb_build_object('description','Preserve richer captured detail',
 'location',(s.normalized_data->'location')||'{"city":"Brugge Center","country":"BE","address":"Existing address"}')),
 null
 from generate_series(44,65)n join venues v on v.id=md5('venue-'||n)::uuid
 join ingestion_staging s on s.id=md5('venue-stage-'||n)::uuid;
update venue_sources set payload_hash=encode(extensions.digest(payload::text,'sha256'),'hex')
 where id in(select md5('venue-source-'||n)::uuid from generate_series(44,65)n);
insert into admin_review_repairs(entity_type,entity_id,reason,next_value)
 select 'ingestion_staging',s.id,'autonomy_staging_approved',to_jsonb(s)
 from ingestion_staging s where s.id in(select md5('venue-stage-'||n)::uuid from generate_series(44,65)n);
update ingestion_staging set reviewed_by=md5('human')::uuid where id=md5('venue-stage-46')::uuid;
delete from admin_review_repairs where entity_id=md5('venue-stage-47')::uuid;
update ingestion_staging set dedup_match_id=md5('other')::uuid where id=md5('venue-stage-48')::uuid;
update ingestion_staging set dedup_match_score=0.9 where id=md5('venue-stage-49')::uuid;
update ingestion_staging set dedup_details=dedup_details||'{"manual_hold":true}' where id=md5('venue-stage-50')::uuid;
update ingestion_staging set enriched_data=enriched_data||'{"manual_hold":true}' where id=md5('venue-stage-51')::uuid;
insert into content_revisions values('ingestion_staging',md5('venue-stage-52')::uuid,'human');
update venues set latitude=52 where id=md5('venue-53')::uuid;
update venues set name='Different venue' where id=md5('venue-54')::uuid;
update venue_sources set payload=jsonb_set(payload,'{normalized,description}','"Tampered"') where id=md5('venue-source-55')::uuid;
update venues set country='FR' where id=md5('venue-56')::uuid;
update ingestion_staging set ai_validation_status='needs_review' where id=md5('venue-stage-57')::uuid;
update ingestion_staging set review_notes='Human hold' where id=md5('venue-stage-58')::uuid;
update admin_review_repairs set next_value=jsonb_set(next_value,'{reviewed_at}',to_jsonb(now()-interval '1 hour'))
 where entity_id=md5('venue-stage-59')::uuid;
update ingestion_staging set raw_data=raw_data||'{"description":"New source facts"}' where id=md5('venue-stage-60')::uuid;
insert into api_private.ingestion_domain_queue values(md5('venue-stage-61')::uuid,now()+interval '5 minutes');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,address}','"New source address"') where id=md5('venue-stage-62')::uuid;
update ingestion_staging set dedup_status='merge_candidate' where id=md5('venue-stage-63')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{sourceId}','"wrong"') where id=md5('venue-stage-64')::uuid;
update ingestion_staging set dedup_status='pending',dedup_match_id=null,dedup_match_table=null,dedup_match_score=0,
 dedup_details='{}',enriched_data='{}',reviewed_at=null,review_notes=null where id=md5('venue-stage-65')::uuid;
create table classified_stage_before as select s.id,to_jsonb(s) value from ingestion_staging s;
create table classified_source_before as select s.id,to_jsonb(s) value from venue_sources s;
create table classified_venue_before as select v.id,to_jsonb(v) value from venues v;
do $test$
declare result jsonb; expected jsonb:=jsonb_build_array(md5('venue-stage-44')::uuid,md5('venue-stage-45')::uuid,md5('venue-stage-65')::uuid);
begin
 if has_function_privilege('authenticated','api_private.reconcile_covered_venue_source_duplicates(integer,boolean)','execute')
 or has_function_privilege('anon','api_private.reconcile_covered_venue_source_duplicates(integer,boolean)','execute')
 then raise exception 'Classified publisher resolver exposed to browser roles';end if;
 if not exists(select 1 from automation_accuracy_rules where reason='covered_venue_source_duplicate:v1' and verifier='person')
 then raise exception 'Missing independent accuracy sampling';end if;
 insert into automation_rule_pauses values('covered_venue_source_duplicate:v1');
 if api_private.reconcile_covered_venue_source_duplicates(100,false)->>'skipped'<>'rule_paused'
 then raise exception 'Accuracy pause ignored';end if;
 delete from automation_rule_pauses;
 result:=api_private.reconcile_covered_venue_source_duplicates(100,true);
 if result->'staging_ids' is null or not (result->'staging_ids' @> expected and result->'staging_ids' <@ expected)
 then raise exception 'Classified publisher eligibility %',result;end if;
 if exists(select 1 from classified_stage_before b join ingestion_staging s using(id) where b.value<>to_jsonb(s))
 then raise exception 'Classified dry run wrote';end if;
 result:=api_private.run_review_automatic_resolution(1,false);
 if (result#>>'{covered_venue_source_duplicates,duplicate_sources}')::int<>1 then raise exception 'Classified batch bound';end if;
 result:=api_private.run_review_automatic_resolution(100,false);
 if (result#>>'{covered_venue_source_duplicates,duplicate_sources}')::int<>2 then raise exception 'Classified remainder %',result;end if;
 if exists(select 1 from classified_source_before b join venue_sources s using(id) where b.value<>to_jsonb(s))
 or exists(select 1 from classified_venue_before b join venues v using(id) where b.value<>to_jsonb(v))
 then raise exception 'Classified reconciliation changed canonical data or source capture';end if;
 if exists(select 1 from classified_stage_before b join ingestion_staging s using(id)
  where (not expected @> jsonb_build_array(s.id) and b.value<>to_jsonb(s))
   or (expected @> jsonb_build_array(s.id) and (s.disposition<>'skipped'
    or s.reviewed_at is distinct from (b.value->>'reviewed_at')::timestamptz
    or s.review_status is distinct from b.value->>'review_status'
    or s.normalized_data is distinct from b.value->'normalized_data'
    or s.raw_data is distinct from b.value->'raw_data'
    or s.enriched_data is distinct from b.value->'enriched_data')))
 then raise exception 'Classified protected row or source content changed';end if;
 if (api_private.reconcile_covered_venue_source_duplicates(100,false)->>'duplicate_sources')::int<>0
 then raise exception 'Classified reconciliation not idempotent';end if;
end $test$;
"""
rss_identity_checks="""
insert into news_articles(id,url,source_id,published_at,image_url,quality_decision,last_quality_run_at)
 select md5('rss-exact-new-'||n)::uuid,'https://publisher.test/rss-new-'||n,md5('rss-new-source')::uuid,
 '2026-10-01T12:00:00Z','https://publisher.test/cover.jpg',
 '{"shouldPublish":true,"isRelevant":true,"isSatire":false,"isAdvertorial":false,"needsManualReview":false,"confidence":0.9,"relevanceScore":0.9,"qualityScoreAfter":0.8}',now()
 from generate_series(1,10)n;
update news_articles set fingerprint=news_compute_fingerprint('Original headline',published_at,source_id,url),
 content_hash=encode(extensions.digest(convert_to('Original publisher body with enough content','UTF8'),'sha256'),'hex')
 where source_id=md5('rss-new-source')::uuid;
insert into ingestion_staging(id,source_entity_id,dedup_status,dedup_match_id,dedup_match_table,dedup_match_score,dedup_details,raw_data,normalized_data,enriched_data)
 select a.id,a.url,'duplicate',a.id,'news_articles',0.98,'{"match_type":"rss_source_url_exact"}',
 jsonb_build_object('url',url,'title','Original headline','source_id',source_id,'published_at',published_at,'content','Original publisher body with enough content','image_url',image_url),
 jsonb_build_object('name','Original headline','sourceId',url,'urls',jsonb_build_array(url),'content','Original publisher body with enough content',
 'metadata',jsonb_build_object('url',url,'source_id',source_id,'published_at',published_at)),
 jsonb_build_object('quality_status','review','auto_publish_blocked_reasons',jsonb_build_array('low_relevance'),'quality_decision',quality_decision)
 from news_articles a where source_id=md5('rss-new-source')::uuid;
update ingestion_staging set dedup_match_id=md5('rss-exact-new-1')::uuid where id=md5('rss-exact-new-2')::uuid;
update ingestion_staging set dedup_details='{"match_type":"url"}' where id=md5('rss-exact-new-3')::uuid;
update ingestion_staging set dedup_details='{"match_type":"rss_source_url_exact","manual_hold":true}' where id=md5('rss-exact-new-4')::uuid;
update ingestion_staging set raw_data=jsonb_set(raw_data,'{content}','"Genuine new transcript not present in the saved article"'),
 normalized_data=jsonb_set(normalized_data,'{content}','"Genuine new transcript not present in the saved article"')
 where id=md5('rss-exact-new-5')::uuid;
update ingestion_staging set review_status='approved' where id=md5('rss-exact-new-6')::uuid;
update ingestion_staging set source_entity_id='https://publisher.test/different' where id=md5('rss-exact-new-7')::uuid;
update ingestion_staging set dedup_status='unique',dedup_match_id=null,dedup_match_score=0,dedup_details='{}'
 where id=md5('rss-exact-new-8')::uuid;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,isSatire}','true') where id=md5('rss-exact-new-9')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{metadata,source_id}','"00000000-0000-0000-0000-000000000999"')
 where id=md5('rss-exact-new-10')::uuid;
create table rss_new_article_before as select id,to_jsonb(a) value from news_articles a;
create table rss_new_stage_before as select id,to_jsonb(s) value from ingestion_staging s;
do $test$
declare result jsonb; expected jsonb:=jsonb_build_array(md5('rss-exact-new-1')::uuid,md5('rss-exact-new-8')::uuid);
begin
 result:=api_private.reconcile_exact_news_source_duplicates(100,true);
 if not(result->'staging_ids' @> expected and result->'staging_ids' <@ expected) then
   raise exception 'RSS exact identity eligibility %',result;end if;
 if exists(select 1 from rss_new_stage_before b join ingestion_staging s using(id) where b.value<>to_jsonb(s))
 then raise exception 'RSS dry run wrote';end if;
 result:=api_private.reconcile_exact_news_source_duplicates(100,false);
 if not(result->'staging_ids' @> expected and result->'staging_ids' <@ expected)
 then raise exception 'RSS exact identity execution %',result;end if;
 if exists(select 1 from rss_new_article_before b join news_articles a using(id) where b.value<>to_jsonb(a))
 then raise exception 'RSS replay mutated a canonical article';end if;
 if exists(select 1 from rss_new_stage_before b join ingestion_staging s using(id)
  where (not expected @> jsonb_build_array(s.id) and b.value<>to_jsonb(s))
  or (expected @> jsonb_build_array(s.id) and (s.disposition<>'skipped' or s.target_record_id<>s.id
   or s.review_status is distinct from b.value->>'review_status'
   or s.raw_data is distinct from b.value->'raw_data'
   or s.normalized_data is distinct from b.value->'normalized_data'
   or s.enriched_data is distinct from b.value->'enriched_data')))
 then raise exception 'RSS replay changed protected/sourced stage';end if;
 if api_private.reconcile_exact_news_source_duplicates(100,false)->>'duplicate_sources'<>'0'
 then raise exception 'RSS replay is not idempotent';end if;
end $test$;
"""
policy=(ROOT/'supabase/migrations/20261022180826_review_automatic_resolution.sql').read_text()
policy=re.search(r'create function api_private.review_news_machine_outcome[\s\S]*?end \$\$;',policy).group(0)
paths=list((ROOT/'supabase/migrations').glob('*_review_exact_news_source_duplicates.sql'));assert len(paths)==1
podcast_migration=ROOT/'supabase/migrations/99991793933580_review_exact_podcast_source_replays.sql'
technical_migration=ROOT/'supabase/migrations/99991794050184_review_podcast_technical_replays.sql'
original_capture_migration=next((ROOT/'supabase/migrations').glob('*_review_original_podcast_capture_replays.sql'))
covered_migration=ROOT/'supabase/migrations/99991794062518_review_covered_podcast_replays.sql'
venue_migration=next((ROOT/'supabase/migrations').glob('*_review_covered_venue_source_duplicates.sql'))
classified_venue_migration=next((ROOT/'supabase/migrations').glob('*_review_classified_publisher_duplicates.sql'))
rss_identity_migration=ROOT/'supabase/migrations/99991798474000_rss_exact_source_identity_replay.sql'
with tempfile.TemporaryDirectory(prefix='qg-news-source-dedup-')as tmp:
 data=Path(tmp)/'data';subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale'],check=True,stdout=subprocess.DEVNULL)
 subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-l',str(Path(tmp)/'postgres.log'),'-o',f'-k {tmp} -p 55499 -c listen_addresses=','-w','start'],check=True,stdout=subprocess.DEVNULL)
 try:
  result=subprocess.run([str(PG/'psql'),'-h',tmp,'-p','55499','-d','postgres','-v','ON_ERROR_STOP=1'],input=schema+policy+paths[0].read_text()+checks+repeat_migration.read_text()+repeat_checks+podcast_migration.read_text()+podcast_checks+technical_migration.read_text()+technical_checks+original_capture_migration.read_text()+original_capture_checks+covered_migration.read_text()+covered_checks+venue_migration.read_text()+venue_checks+classified_venue_setup+classified_venue_migration.read_text()+classified_venue_checks+rss_identity_migration.read_text()+rss_identity_checks,text=True,capture_output=True)
  if result.returncode:raise RuntimeError(result.stderr)
 finally:subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL)
print('PASS: source/editorial protections, 65 covered venue cases, classified automatic-approval audit, payload hashes, rule pause, scheduled bounds/leases/live DAGs, unchanged catalogue/captures')
