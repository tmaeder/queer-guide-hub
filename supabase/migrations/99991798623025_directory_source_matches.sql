create or replace function api_private.directory_local_sources() returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 if not pg_try_advisory_xact_lock(hashtext('directory_local_sources')) then return 0;end if;
 with batch as materialized (
   select d.kind,d.entity_id,d.checked_at,s.name,s.city,coalesce(v.city_id,o.city_id) city_id
   from public.directory_social_checks d
   join api_private.directory_social_scope s using(kind,entity_id)
   left join public.venues v on d.kind='venue' and v.id=d.entity_id
   left join public.organizations o on d.kind='organization' and o.id=d.entity_id
   where d.evidence->>'newsStatus'='unavailable' and not (d.evidence ? 'local_sources')
     and d.evidence->>'checked_url' is not distinct from s.website
   order by d.checked_at,d.entity_id limit 120 for update of d skip locked
 )
 update public.directory_social_checks d set evidence=d.evidence||jsonb_build_object('local_sources',
   jsonb_build_object('checked_at',now(),'news_eligible',coalesce(length(trim(b.city))>=2 and length(trim(b.name))>=4 and b.name ~ '[[:alnum:]]{3}',false),
    'articles',array(
      select a.url from public.news_articles a
      where length(trim(b.city))>=2 and length(trim(b.name))>=4 and b.name ~ '[[:alnum:]]{3}'
       and a.title ilike '%'||replace(replace(replace(b.name,'!','!!'),'%','!%'),'_','!_')||'%' escape '!'
       and a.published_at between now()-interval '180 days' and now()
       and a.quality_status='passed' and a.archived_at is null and a.duplicate_of_id is null
       and not coalesce(a.is_premium,false) and a.url like 'https://%'
       and strpos(' '||regexp_replace(lower(a.title),'[^[:alnum:]]+',' ','g')||' ',
          ' '||trim(regexp_replace(lower(b.name),'[^[:alnum:]]+',' ','g'))||' ')>0
       and (b.city_id=any(a.city_ids) or strpos(' '||regexp_replace(lower(a.title||' '||coalesce(a.excerpt,'')),'[^[:alnum:]]+',' ','g')||' ',
          ' '||trim(regexp_replace(lower(b.city),'[^[:alnum:]]+',' ','g'))||' ')>0)
       order by a.published_at desc limit 3),
    'events',array(
      select e.id from public.events e where
       ((b.kind='venue' and e.venue_id=b.entity_id) or (b.kind='organization' and e.organizer_id=b.entity_id))
       and e.start_date between now()-interval '180 days' and now()+interval '90 days'
       and e.last_verified_at>now()-interval '30 days' and e.status='published'
       and e.review_status='approved' and e.is_public and not e.safety_gated
       and not e.gated_location_private and e.duplicate_of_id is null order by e.start_date desc limit 3)))
 from batch b where d.entity_id=b.entity_id and d.kind=b.kind and d.checked_at=b.checked_at;
 get diagnostics saved=row_count;
 return saved;
end $$;

revoke all on function api_private.directory_local_sources() from public,anon,authenticated;

-- Re-evaluate existing candidate links with whole-word boundaries.
update public.directory_social_checks set evidence=evidence-'local_sources'
 where jsonb_array_length(evidence#>'{local_sources,articles}')>0;
