-- Two cities carried a same-name place's identifier or pin (geography country cases).
--
--   Sarn (GB, region Wales): the birthplace of Gareth Thomas ("Sarn, Wales (UK)"), but it
--     held Q659815 and 46.72/9.40, which are Sarn in Graubünden, Switzerland. The Swiss
--     identifier and pin are cleared rather than replaced (prefer null to a guess); the
--     country stays GB.
--   Salinas (UY, region Canelones): its pin 36.68/-121.66 is Salinas, California. Both of
--     its venues are at Atlántida, Canelones (-34.78/-55.83, -34.76/-55.84), so the pin
--     moves to the centroid of its own venues.
-- Guarded on the values being replaced; prior values kept in field_provenance.
set local lock_timeout='5s';

update public.cities set
  field_provenance = coalesce(field_provenance,'{}'::jsonb) || jsonb_build_object('namesake_cleared', jsonb_build_object(
    'at', now(), 'wikidata_qid', wikidata_qid, 'latitude', latitude, 'longitude', longitude,
    'reason', 'Q659815 and the pin are Sarn, Graubünden (CH); this record is Sarn, Wales')),
  wikidata_qid = null, latitude = null, longitude = null, updated_at = now()
 where id = '37f6f6f1-d686-48bc-b19f-e82f92a1e540' and wikidata_qid = 'Q659815';

update public.cities set
  field_provenance = coalesce(field_provenance,'{}'::jsonb) || jsonb_build_object('latitude', jsonb_build_object(
    'source', 'derived:own_venues_centroid', 'previous', jsonb_build_array(latitude, longitude), 'at', now(),
    'reason', 'previous pin was Salinas, California; both venues are in Atlántida, Canelones')),
  latitude = -34.7703, longitude = -55.8378, updated_at = now()
 where id = 'ff5f135f-f3aa-474c-af05-3ffdc258ba48' and latitude = 36.67777778;

-- Only where the cities exist: a fresh database (CI snapshot replay) does not hold them.
select public.geo_cms_verify(id) from public.cities
 where id in ('37f6f6f1-d686-48bc-b19f-e82f92a1e540', 'ff5f135f-f3aa-474c-af05-3ffdc258ba48');

do $verify$ begin
 if exists(select 1 from public.cities where id='37f6f6f1-d686-48bc-b19f-e82f92a1e540' and wikidata_qid='Q659815')
  or exists(select 1 from public.cities where id='ff5f135f-f3aa-474c-af05-3ffdc258ba48' and latitude > 0) then
  raise exception 'Sarn/Salinas still carry a namesake identifier or pin'; end if;
end $verify$;
