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
-- earlier version. Nothing is skipped while a capture is still pending.
--
-- No capture and no article is written.

set local lock_timeout = '10s';

do $patch$
declare
  v_src text := pg_get_functiondef('public.rss_podcast_settled_captures(jsonb)'::regprocedure);
  v_from text := $a$ select c.sid,c.feed_id::text from catalogue c$a$;
  v_to text := $a$ select q.sid,q.feed_id::text from qualified q
 where not exists(select 1 from public.ingestion_staging open where open.source_name='rss-news'
     and open.target_table='news_articles' and open.source_entity_id=q.sid and open.disposition='pending')
   and 3=(select count(*) from (
     select r.raw_data,r.disposition from public.ingestion_staging r
     where r.source_name='rss-news' and r.target_table='news_articles' and r.source_entity_id=q.sid
     order by r.created_at desc,r.id desc limit 3) newest
     where newest.raw_data=q.raw and newest.disposition in('rejected','committed','inserted','updated'))
 union
 select c.sid,c.feed_id::text from catalogue c$a$;
begin
  if position(v_to in v_src) > 0 then return; end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'rss_podcast_settled_captures: result query not found exactly once';
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_code text := regexp_replace(
    pg_get_functiondef('public.rss_podcast_settled_captures(jsonb)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('where newest.raw_data=q.raw and newest.disposition in' in v_code) = 0 then
    raise exception 'P1: repeated podcast captures do not settle';
  end if;
  if has_function_privilege('anon', 'public.rss_podcast_settled_captures(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.rss_podcast_settled_captures(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.rss_podcast_settled_captures(jsonb)', 'execute') then
    raise exception 'P2: grants of rss_podcast_settled_captures changed';
  end if;
  perform * from public.rss_podcast_settled_captures('[]'::jsonb);
end
$verify$;
