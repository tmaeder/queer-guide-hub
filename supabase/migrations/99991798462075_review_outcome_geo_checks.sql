-- "Not a city" verifies geography before and after updating classification.
-- Expose each indexed foreign key to the planner instead of hiding it in CASE.
CREATE OR REPLACE FUNCTION api_private.geo_cms_record(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  perform public.geo_cms_assert_reader();
  select jsonb_build_object(
    'id',g.id,'place_type',g.place_type,'name',g.name,'slug',g.slug,
    'parent_id',g.parent_id,'country_id',g.country_id,'city_id',g.city_id,
    'latitude',g.latitude,'longitude',g.longitude,'updated_at',g.updated_at,
    'safety_gated',g.safety_gated,'duplicate_of_id',g.duplicate_of_id,
    'child_count',(select count(*) from geo_places ch where ch.parent_id=g.id and ch.place_type in ('city','village') and ch.duplicate_of_id is null),
    'venue_count',(select count(*) from venues v where v.duplicate_of_id is null and v.review_status is distinct from 'archived' and ((g.place_type='country' and v.country_id=g.id)
      or (g.place_type='city' and v.city_id=g.id)
      or (g.place_type='village' and v.queer_village_id=g.id))),
    'event_count',(select count(*) from events e where e.duplicate_of_id is null and e.status is distinct from 'cancelled' and ((g.place_type='country' and e.country_id=g.id)
      or (g.place_type='city' and e.city_id=g.id)
      or (g.place_type='village' and e.queer_village_id=g.id))),
    'hotel_count',(select count(*) from hotels h where h.duplicate_of_id is null and h.archived_at is null and ((g.place_type='country' and h.country_id=g.id)
      or (g.place_type='city' and h.city_id=g.id)
      or (g.place_type='village' and h.queer_village_id=g.id))),
    'path',concat_ws(' > ',case when g.place_type<>'country' then co.name end,case when g.place_type='village' then concat_ws(' ',ci.name,ci.region_code) end,concat_ws(' ',g.name,case when g.place_type='city' then ci.region_code end)),
    'country_name',co.name,'country_code',co.code,'city_name',ci.name,'region_code',ci.region_code,'region_name',ci.region_name,
    'source_table',case g.place_type when 'country' then 'countries' when 'city' then 'cities' when 'village' then 'queer_villages' end,
    'verification_status',case when vf.place_id is not null and vf.fingerprint is distinct from public.geo_cms_fingerprint(g.id) then 'stale' else coalesce(vf.status,'missing') end,'verification',to_jsonb(vf),
    'workflow_state',cm.workflow_state,'seo_indexable',g.seo_indexable
  ) into v_result
  from geo_places g left join countries co on co.id=g.country_id left join cities ci on ci.id=g.city_id
  left join geo_cms_verifications vf on vf.place_id=g.id
  left join cms_content_metadata cm on cm.source_id=g.id and cm.source_table=case g.place_type when 'country' then 'countries' when 'city' then 'cities' when 'village' then 'queer_villages' end
  where g.id=p_id and g.place_type in ('country','city','village');
  return v_result;
end $function$
;

REVOKE ALL ON FUNCTION api_private.geo_cms_record(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION api_private.geo_cms_record(uuid) TO authenticated, service_role;
