-- Keep the strict no-mutation replay resolver eligible after the dedup
-- stage recognizes RSS's exact source receipt shape. This only extends the
-- identity precondition; every original editorial, body, media, quality,
-- human-hold and immutable catalogue postcondition remains untouched.
do $migration$
declare
 d text:=pg_get_functiondef('api_private.reconcile_exact_news_source_duplicates(integer,boolean)'::regprocedure);
 a text:=$anchor$and coalesce(s.dedup_status,'pending')in('pending','unique')and s.dedup_match_id is null
 and coalesce(s.dedup_match_table,'news_articles')='news_articles'and coalesce(s.dedup_match_score,0)=0$anchor$;
 b text:=$replacement$and (
  (coalesce(s.dedup_status,'pending')in('pending','unique')and s.dedup_match_id is null
   and coalesce(s.dedup_match_table,'news_articles')='news_articles'and coalesce(s.dedup_match_score,0)=0)
  or (s.dedup_status='duplicate' and s.dedup_match_id=article.id
   and s.dedup_match_table='news_articles' and s.dedup_match_score>=0.98
   and s.dedup_details->>'match_type'='rss_source_url_exact'
   and s.source_entity_id=article.url and s.normalized_data->>'sourceId'=article.url)
 )$replacement$;
begin
 if d is null then raise exception 'exact RSS replay resolver missing'; end if;
 if position(b in d)>0 then return; end if;
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then
   raise exception 'RSS exact identity resolver anchor changed';
 end if;
 execute replace(d,a,b);
end;
$migration$;
