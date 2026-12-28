-- RSS podcast repeats must compare the complete captured publisher payload,
-- not just title/body (audio, transcript, image, date and feed identity can
-- change independently). Never modify a prior capture or a canonical article.
create or replace function api_private.podcast_replay_plain_text(p_text text)
returns text language sql immutable set search_path='' as $fn$
 select regexp_replace(btrim(regexp_replace(p_text,'<[^>]+>',' ','g')),'[[:space:]]+',' ','g')
$fn$;
revoke all on function api_private.podcast_replay_plain_text(text) from public,anon,authenticated,service_role;

create or replace function public.rss_podcast_settled_captures(p_items jsonb)
returns table(source_entity_id text,source_id text)
language plpgsql stable security definer set search_path='' as $fn$
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>20 or pg_column_size(p_items)>1100000 then return;end if;
 return query
 with input as materialized (
   select i->>'id' sid,i->'raw' raw,i->'normalized' norm from jsonb_array_elements(p_items) i
   where jsonb_typeof(i->'raw')='object' and jsonb_typeof(i->'normalized')='object'
     and length(i::text)<=262144 and length(i->>'id')<=2048
 ), qualified as materialized (
   select i.*,s.id feed_id from input i join public.news_sources s on s.id::text=i.raw->>'source_id'
   where s.feed_type='podcast' and s.source_type='rss' and s.is_active and not s.auto_paused and not s.is_aggregator
     and i.raw->>'media_type'='podcast' and i.norm#>>'{metadata,media_type}'='podcast'
     and i.sid=i.raw->>'url' and i.sid=i.norm->>'sourceId' and i.sid=i.norm#>>'{metadata,url}'
     and i.norm->'urls'=jsonb_build_array(i.sid)
     and i.raw->>'source_id'=i.norm#>>'{metadata,source_id}'
     and i.sid ~ '^https://[^/?#]+/[^/?#][^#]*$'
     and i.raw->>'audio_url' ~ '^https://[^/?#]+/[^/?#].*$'
     and nullif(btrim(i.raw->>'title'),'') is not null and nullif(btrim(i.norm->>'name'),'') is not null
     and length(btrim(i.raw->>'content'))>=20 and length(btrim(i.norm->>'description'))>=20
     and jsonb_typeof(i.raw->'podcast_transcript_links') in('array','null')
     and i.raw->>'audio_url'=i.norm#>>'{metadata,audio_url}'
     and i.raw->'podcast_transcript_links' is not distinct from i.norm#>'{metadata,podcast_transcript_links}'
     and i.raw->>'duration_seconds' is not distinct from i.norm#>>'{metadata,duration_seconds}'
     and i.raw->>'image_url' is not distinct from i.norm#>>'{metadata,image_url}'
     and case when pg_input_is_valid(i.raw->>'published_at','timestamptz')
          and pg_input_is_valid(i.norm#>>'{metadata,published_at}','timestamptz')
       then (i.raw->>'published_at')::timestamptz=(i.norm#>>'{metadata,published_at}')::timestamptz else false end
     and (select count(*) from input other where other.sid=i.sid)=1
 ), receipts as materialized (
   select i.*,p.id receipt_id,p.disposition,p.review_status,p.reviewed_by,p.reviewed_at,p.target_record_id,
     p.enriched_data,p.dedup_details,p.normalized_data prior_normalized
   from qualified i cross join lateral (
     -- Latest exact source identity only; a newer distinct or pending capture
     -- must never be overridden by an older terminal decision.
     select r.* from public.ingestion_staging r
     where r.source_name='rss-news' and r.target_table='news_articles'
       and r.source_entity_id=i.sid and r.raw_data->>'source_id'=i.feed_id::text
     order by r.created_at desc,r.id desc limit 1
   ) p
   where p.source_type='rss-news' and p.raw_data=i.raw
     and p.normalized_data->>'sourceId'=i.sid and p.normalized_data#>>'{metadata,source_id}'=i.feed_id::text
     and p.normalized_data->>'name'=i.norm->>'name'
     and p.normalized_data->>'description'=i.norm->>'description'
     and p.normalized_data#>>'{metadata,excerpt}' is not distinct from i.norm#>>'{metadata,excerpt}'
     and not exists(select 1 from public.ingestion_staging active where active.source_name='rss-news'
       and active.target_table='news_articles' and active.source_entity_id=i.sid
       and active.disposition='pending')
     and (
       (p.disposition='rejected' and p.review_status='rejected' and p.reviewed_by is not null and p.reviewed_at is not null)
       or (p.disposition in('committed','inserted','updated') and p.review_status in('auto','approved') and p.target_record_id is not null
         and coalesce(p.enriched_data->>'manual_hold','false')='false'
         and coalesce(p.enriched_data->>'manual_review_required','false')='false'
         and coalesce(p.dedup_details->>'manual_hold','false')='false')
     )
 ), catalogue as materialized (
   -- Count *all* rows for that URL: archived, merged, other source or
   -- ambiguous rows disqualify skipping rather than being ignored.
   select r.*,a.id article_id,a.url article_url,a.source_id article_source_id,a.title,a.content,a.excerpt,a.image_url,a.author,
     a.published_at,a.media_type,a.audio_url,a.duration_seconds,a.podcast_transcript_links,
     a.podcast_transcript_feed_links,a.duplicate_of_id,a.archived_at,a.seo_indexable,a.quality_status,
     a.quality_decision,a.auto_publish_blocked_reasons,a.integrity_flags,a.sensitivity_flags,a.needs_attention,
     a.editorial_note,a.podcast_transcript_pending,a.podcast_text_pending_since,a.has_code_residue,
     count(a.id) over(partition by r.sid) article_count
   from receipts r left join public.news_articles a on a.url=r.sid or a.canonical_url=r.sid
 )
 select c.sid,c.feed_id::text from catalogue c
 where (c.article_count=0 and c.disposition='rejected') -- explicit exact human rejection, no existing catalogue identity
 or (c.article_count=1 and c.article_url=c.sid and c.article_source_id=c.feed_id and c.media_type='podcast'
   and c.duplicate_of_id is null and c.archived_at is null and c.seo_indexable and c.quality_status='passed'
   and c.needs_attention=false and c.auto_publish_blocked_reasons='{}'::text[] and c.integrity_flags='{}'::text[]
   and coalesce(c.sensitivity_flags,'{}'::jsonb) in('{}'::jsonb,'[]'::jsonb)
   and coalesce(c.editorial_note,'')='' and c.podcast_transcript_pending=false and c.podcast_text_pending_since is null
   and c.has_code_residue is distinct from true
   and c.quality_decision->>'needsManualReview' is distinct from 'true'
   and c.quality_decision->>'isRelevant' is distinct from 'false'
   and c.quality_decision->>'shouldPublish' is distinct from 'false'
   and c.quality_decision->>'isSatire' is distinct from 'true'
   and c.quality_decision->>'isAdvertorial' is distinct from 'true'
   and c.title=c.norm->>'name'
   and c.published_at=(c.raw->>'published_at')::timestamptz
   and api_private.podcast_replay_plain_text(c.content)=api_private.podcast_replay_plain_text(c.norm->>'description')
   and api_private.podcast_replay_plain_text(c.excerpt) is not distinct from api_private.podcast_replay_plain_text(c.norm#>>'{metadata,excerpt}')
   and c.audio_url=c.raw->>'audio_url' and c.duration_seconds::text is not distinct from c.raw->>'duration_seconds'
   and c.image_url is not distinct from c.raw->>'image_url'
   and c.author is not distinct from c.norm#>>'{metadata,author}'
   and c.podcast_transcript_links is not distinct from c.raw->'podcast_transcript_links'
   and c.podcast_transcript_feed_links is not distinct from c.raw->'podcast_transcript_links'
   and not exists(select 1 from public.content_revisions h where h.source_table='news_articles' and h.source_id=c.article_id and h.actor_kind='human')
   and (c.disposition='rejected' or (c.target_record_id=c.article_id
     and c.quality_decision->>'shouldPublish'='true'
     and api_private.review_news_machine_outcome(jsonb_build_object('quality_status',c.quality_status,'auto_publish',true,
       'quality_decision',c.quality_decision,'auto_publish_blocked_reasons',to_jsonb(c.auto_publish_blocked_reasons)))='publish'))
 );
end;
$fn$;
revoke all on function public.rss_podcast_settled_captures(jsonb) from public,anon,authenticated;
grant execute on function public.rss_podcast_settled_captures(jsonb) to service_role;

-- Old edge versions and a podcast changing its media type must also fail open:
-- no RSS podcast rejection is valid evidence for the legacy text-only check.
do $patch$
declare d text:=pg_get_functiondef('public.news_settled_rejections(text,jsonb)'::regprocedure);
 a text:=$a$and s.disposition = 'rejected'$a$;
 b text:=a||$b$
   and (p_source_name<>'rss-news' or coalesce(s.raw_data->>'media_type','article')<>'podcast')$b$;
begin
 if position(b in d)>0 then return;end if;
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Legacy news rejection anchor changed';end if;
 execute replace(d,a,b);
end $patch$;
