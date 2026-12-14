-- An unrelated venue edit anywhere in a city used to reset every event's
-- research fingerprint. Only actual matching candidates are new evidence.
set local lock_timeout='5s';
create or replace function api_private.review_venue_catalogue_context(p_city uuid,p_country uuid,p_name text)
returns jsonb language sql stable set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(v) order by v.id),'[]') from (
  select v.id,v.name,v.address,v.website,v.latitude,v.longitude
  from public.venues v where v.city_id=p_city and v.country_id=p_country
   and v.duplicate_of_id is null and v.closed_at is null
   and (public.dedup_despace(v.name)=public.dedup_despace(p_name)
    or extensions.similarity(v.name,p_name)>=0.80)
  order by (public.dedup_despace(v.name)=public.dedup_despace(p_name)) desc,
   extensions.similarity(v.name,p_name) desc,v.id limit 6
 ) v
$fn$;
revoke all on function api_private.review_venue_catalogue_context(uuid,uuid,text) from public,anon,authenticated;
grant execute on function api_private.review_venue_catalogue_context(uuid,uuid,text) to service_role;
do $patch$
declare d text; anchor text := $a$'catalogue_updated_at',a.catalogue_updated_at$a$;
 join_anchor text := 'left join venue_city_activity a on a.city_id=e.city_id';
begin
 d:=pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure);
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
  or (length(d)-length(replace(d,join_anchor,'')))/length(join_anchor)<>1 then
  raise exception 'Venue review fingerprint contract changed';
 end if;
 d:=replace(d,anchor,$a$'catalogue_candidates',api_private.review_venue_catalogue_context(e.city_id,e.country_id,e.venue_name)$a$);
 execute replace(d,join_anchor,'');
end $patch$;
