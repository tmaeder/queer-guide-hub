-- Accept a comma-delimited locality, optionally prefixed by its verified postal
-- code. Keep the existing country, polygon, distance and uniqueness checks.
create function api_private.verified_postal_locality(
  locality text, postal text, street text, evidence jsonb
) returns boolean language sql stable strict parallel safe security invoker set search_path='' as $body$
 select length(postal) between 4 and 10 and postal ~ '^[[:alnum:] -]+$'
  and evidence->>'postal_code'=postal and evidence->>'locality'=locality
  and evidence->>'boundary' ~ '^([0-9]{7}|[A-Z]{2}_[A-Z0-9]+)$'
  and evidence->>'geonames_id' ~ '^[0-9]+$'
  and exists (
    select from regexp_split_to_table(street, ',') part
    where lower(extensions.unaccent(trim(part))) in
      (lower(extensions.unaccent(locality)),lower(extensions.unaccent(postal||' '||locality)))
  )
$body$;
revoke all on function api_private.verified_postal_locality(text,text,text,jsonb) from public,anon,authenticated;

do $patch$
declare
 src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 anchor text:='when length(trim(n.postal_code))>=4 and exists(';
 addition text:=$rule$when api_private.verified_postal_locality(n.name,n.postal_code,n.address,c.field_provenance->'verified_postal_locality')
   and api_private.city_link_state_receipt_conflicts(n.id,n.region_code)='[]'::jsonb
   and exists(select from public.venues v where v.id=n.id and not v.gated_location_private
    and v.category not in ('cruising','toilet') and not exists(
     select from public.review_queue q where q.entity_id=v.id and q.entity_type='venue'
     and q.review_type='city_link_conflict' and q.status='pending'
     and q.details ?| array['manual_hold','manual_review_required','force_review','human_reviewed']))
   then 'verified_postal_locality'
 $rule$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position('verified_postal_locality' in src)>0 then
  raise exception 'Unexpected locality resolver';
 end if;
 execute replace(src,anchor,addition||anchor);
end $patch$;
