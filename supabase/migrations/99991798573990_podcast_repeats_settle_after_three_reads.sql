-- The same podcast episodes were read again with every feed fetch, up to seven
-- times a day, although nothing in them had changed. The exact capture check
-- skips an episode only when a person rejected it or when the published article
-- matches it in every field. It never applies to an episode the checks reject,
-- to one that is kept out of search engines, or to one whose excerpt was edited.
--
-- Once the three newest captures of an episode carry the identical publisher
-- payload and all three are finished, reading it a fourth time cannot add
-- anything, whatever their outcome was. Articles already stop after three
-- identical rejections (news_settled_rejections).
--
-- The whole payload is compared, so a changed title, text, date, audio file,
-- image or transcript is read again, also when a publisher goes back to an
-- earlier version. A parser change to publisher-derived normalized fields is
-- also read again; derived tags are not part of the identity. A pending review
-- or unresolved explicit manual hold is never settled by the repeat arm.
--
-- No capture and no article is written.

set local lock_timeout = '10s';

do $patch$
declare
  v_src text := pg_get_functiondef('public.rss_podcast_settled_captures(jsonb)'::regprocedure);
  v_acl text := (select p.proacl::text from pg_proc p
    where p.oid='public.rss_podcast_settled_captures(jsonb)'::regprocedure);
  v_from text := $a$ select c.sid,c.feed_id::text from catalogue c$a$;
  v_to text := $a$ select q.sid,q.feed_id::text from qualified q
 where not exists(select 1 from public.ingestion_staging open where open.source_name='rss-news'
     and open.target_table='news_articles' and open.source_entity_id=q.sid
     and (open.disposition='pending' or open.review_status='pending_review'
       or coalesce(open.enriched_data->>'manual_hold','false')<>'false'
       or coalesce(open.enriched_data->>'manual_review_required','false')<>'false'
       or coalesce(open.dedup_details->>'manual_hold','false')<>'false'))
   and 3=(select count(*) from (
     select r.source_type,r.raw_data,r.normalized_data,r.disposition,r.review_status from public.ingestion_staging r
     where r.source_name='rss-news' and r.target_table='news_articles' and r.source_entity_id=q.sid
     order by r.created_at desc,r.id desc limit 3) newest
     where newest.source_type='rss-news' and newest.raw_data=q.raw
       and newest.normalized_data->>'sourceId'=q.sid
       and newest.normalized_data#>>'{metadata,source_id}'=q.feed_id::text
       and newest.normalized_data#>>'{metadata,url}'=q.sid
       and newest.normalized_data#>>'{metadata,media_type}'='podcast'
       and newest.normalized_data->'urls'=q.norm->'urls'
       and newest.normalized_data->>'name'=q.norm->>'name'
       and newest.normalized_data->>'description'=q.norm->>'description'
       and newest.normalized_data#>>'{metadata,excerpt}' is not distinct from q.norm#>>'{metadata,excerpt}'
       and newest.normalized_data#>>'{metadata,author}' is not distinct from q.norm#>>'{metadata,author}'
       and newest.normalized_data#>>'{metadata,published_at}' is not distinct from q.norm#>>'{metadata,published_at}'
       and newest.normalized_data#>>'{metadata,audio_url}' is not distinct from q.norm#>>'{metadata,audio_url}'
       and newest.normalized_data#>>'{metadata,image_url}' is not distinct from q.norm#>>'{metadata,image_url}'
       and newest.normalized_data#>>'{metadata,duration_seconds}' is not distinct from q.norm#>>'{metadata,duration_seconds}'
       and newest.normalized_data#>'{metadata,podcast_transcript_links}' is not distinct from q.norm#>'{metadata,podcast_transcript_links}'
       and ((newest.disposition='rejected' and newest.review_status in('auto','rejected'))
         or (newest.disposition in('committed','inserted','updated') and newest.review_status in('auto','approved'))))
 union
 select c.sid,c.feed_id::text from catalogue c$a$;
begin
  if position(v_to in v_src) > 0 then return; end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'rss_podcast_settled_captures: result query not found exactly once';
  end if;
  execute replace(v_src, v_from, v_to);
  if (select p.proacl::text from pg_proc p
      where p.oid='public.rss_podcast_settled_captures(jsonb)'::regprocedure) is distinct from v_acl then
    raise exception 'grants of rss_podcast_settled_captures changed';
  end if;
end
$patch$;

do $verify$
declare
  v_code text := regexp_replace(
    pg_get_functiondef('public.rss_podcast_settled_captures(jsonb)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('where newest.source_type=''rss-news'' and newest.raw_data=q.raw' in v_code) = 0 then
    raise exception 'P1: repeated podcast captures do not settle';
  end if;
  perform * from public.rss_podcast_settled_captures('[]'::jsonb);
end
$verify$;
