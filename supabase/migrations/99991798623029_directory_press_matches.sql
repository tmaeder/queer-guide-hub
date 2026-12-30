-- Context only. Phrase search across publisher title, summary and body can find
-- mentions outside headlines. No article text or private directory fields copied.
create or replace function api_private.directory_press_links(p_name text,p_city text)
returns text[] language sql stable security invoker set search_path='' as $$
 select array(
   select a.url from api_private.directory_press p join public.news_articles a on a.id=p.article_id
   where length(trim(p_name)) between 6 and 120 and length(trim(p_city)) between 3 and 90
    and lower(trim(p_name))<>lower(trim(p_city))
    and p.terms @@ (phraseto_tsquery('simple',p_name) && phraseto_tsquery('simple',p_city))
    and a.published_at between now()-interval '365 days' and now()
    and a.quality_status='passed' and not coalesce(a.is_premium,false)
    and a.duplicate_of_id is null and a.archived_at is null and a.url like 'https://%'
    and p.revision is not distinct from a.updated_at
    -- Require an actual nearby mention, not lexemes joined across field boundaries.
    and (
      strpos(lower(a.title),lower(trim(p_name)))>0
      or (trim(p_name) ~ '[[:alnum:]].*[[:space:]].*[[:alnum:]]' and length(trim(p_name))>=8
        and lower(trim(p_name)) !~ '^the [^ ]+$'
        and exists(select from unnest(array[left(a.excerpt,800),left(a.content,5000)]) body
          where strpos(lower(body),lower(trim(p_name)))>0
          and (strpos(lower(a.title),lower(trim(p_city)))>0 or
            strpos(lower(substr(body,greatest(strpos(lower(body),lower(trim(p_name)))-180,1),
              360+length(p_name))),lower(trim(p_city)))>0)))
    )
   order by a.published_at desc limit 3)
$$;

revoke all on function api_private.directory_press_links(text,text) from public,anon,authenticated;

create or replace function api_private.directory_press_backfill() returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 if exists(select from cron.job where jobname='directory-press-index' and schedule='6 seconds') then return 0;end if;
 if not pg_try_advisory_xact_lock(hashtext('directory_press_backfill')) then return 0;end if;
 with batch as materialized (
   select d.kind,d.entity_id,d.checked_at,s.name,s.city
   from public.directory_social_checks d join api_private.directory_social_scope s using(kind,entity_id)
   where d.evidence->>'newsStatus'='unavailable' and d.evidence ? 'local_sources'
    and not (d.evidence ? 'publisher_search')
    and (d.evidence->>'checked_url') is not distinct from s.website
   order by d.checked_at,d.entity_id limit 180 for update of d skip locked
 )
 update public.directory_social_checks d set evidence=d.evidence||jsonb_build_object(
   'publisher_search',jsonb_build_object('checked_at',now(),'articles',api_private.directory_press_links(b.name,b.city)))
 from batch b where d.kind=b.kind and d.entity_id=b.entity_id and d.checked_at=b.checked_at;
 get diagnostics saved=row_count;
 if saved<180 and exists(select from cron.job where jobname='directory-press-recovery' and schedule='12 seconds')
   and not exists(select from public.directory_social_checks where checked_at is null) then
   perform cron.schedule('directory-press-recovery','*/5 * * * *','select api_private.directory_press_backfill()');
 end if;
 return saved;
end $$;

revoke all on function api_private.directory_press_backfill() from public,anon,authenticated;

-- Research can run before a listing has reached either sweep.
create or replace function public.directory_review_press(p_review uuid) returns text[]
language sql stable security invoker set search_path='' as $$
 select api_private.directory_press_links(s.name,s.city)
 from public.review_queue q join api_private.directory_social_scope s
 on s.kind=q.entity_type and s.entity_id=q.entity_id
 where q.id=p_review and q.review_type='directory_closure_check' and q.status='pending'
   and q.resolved_by is null and coalesce(q.details->>'manual_hold','false')<>'true'
$$;

revoke all on function public.directory_review_press(uuid) from public,anon,authenticated;

grant execute on function public.directory_review_press(uuid) to service_role;

grant execute on function api_private.directory_press_links(text,text) to service_role;

grant select on api_private.directory_press to service_role;

select cron.schedule('directory-press-recovery','12 seconds','select api_private.directory_press_backfill()');
