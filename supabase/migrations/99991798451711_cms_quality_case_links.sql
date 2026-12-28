-- Match the entity aliases used by reviewEvidence.ts. Some quality providers
-- only supply content_type. A populated entity_table always takes precedence.
create or replace function api_private.cms_related_cases(p_table text,p_id uuid)
returns uuid[] language sql stable security definer set search_path='' as $$
 with names as (
   select array[p_table, case p_table
     when 'venues' then 'venue'
     when 'events' then 'event'
     when 'organizations' then 'organization'
     when 'personalities' then 'personality'
     when 'cities' then 'city'
     when 'countries' then 'country'
     when 'queer_villages' then 'village'
     when 'marketplace_listings' then 'product'
     when 'marketplace_brands' then 'brand'
     when 'unified_tags' then 'tag'
     when 'milestones' then 'milestone'
     when 'hotels' then 'hotel'
     when 'community_groups' then 'group'
     when 'news_articles' then 'news'
   end] as accepted
 )
 select array(
   select c.id from public.admin_review_cases c cross join names
   where auth.uid() is not null and c.active and c.item->>'entity_id'=p_id::text
     and (c.item->>'entity_table'=any(names.accepted)
       or (c.item->>'entity_table' is null and c.item->>'content_type'=any(names.accepted)))
     and case api_private.review_summary_role_key()
       when 'admin' then true
       when 'moderator' then c.required_role in ('moderator','editor')
       when 'editor' then c.required_role='editor'
       else false end
   order by c.created_at,c.id
 )
$$;
revoke all on function api_private.cms_related_cases from public,anon;
grant execute on function api_private.cms_related_cases to authenticated;
