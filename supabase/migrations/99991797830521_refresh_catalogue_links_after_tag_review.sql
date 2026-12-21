-- Recheck catalogue links after moderation changes tags without editing the source.
set local lock_timeout='5s';

create index tag_suggestions_recent_catalogue_review
  on public.tag_suggestions(reviewed_at)
  where reviewed_at is not null and entity_id is not null
    and status in ('approved','auto_approved','rejected','superseded');

do $patch$
declare
  definition text:=pg_get_functiondef('api_private.enqueue_recent_catalogue_tag_documents()'::regprocedure);
  anchor constant text:=$old$  )
  insert into api_private.catalogue_tag_pending_documents$old$;
  reviewed constant text:=$new$    union all
    select p.content_type,s.entity_id,s.reviewed_at
    from public.tag_suggestions s
    join api_private.catalogue_tag_progress p on p.content_type=case s.entity_type
      when 'events' then 'event'
      when 'venues' then 'venue'
      when 'organizations' then 'organization'
      when 'marketplace_listing' then 'marketplace'
      when 'community_group' then 'group'
      else s.entity_type end
    where s.reviewed_at>=now()-interval '1 hour' and s.entity_id is not null
      and s.status in ('approved','auto_approved','rejected','superseded')
  )
  insert into api_private.catalogue_tag_pending_documents$new$;
begin
  if strpos(definition,anchor)=0 then raise exception 'Catalogue recent refresh definition changed'; end if;
  execute replace(definition,anchor,reviewed);
end $patch$;
