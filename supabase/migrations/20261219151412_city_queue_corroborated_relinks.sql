-- City review queue: relink the content that two independent signals place in
-- a real city, and register two Chiang Mai subdistricts as localities.
--
-- 17 city_identity cases are open, every one a tmp- placeholder shell with no
-- identifier that still carries venues, events or birthplace links, so the
-- shell archiver (run_review_autonomy_geo_nonplace) leaves them alone. The
-- content was read row by row (2026-12-19). Most of it cannot be placed
-- without guessing: county and state shells (Long Island, Florida, Minnesota,
-- Nash, Jefferson, Golden Valley, Rockland ...) carry rows whose only location
-- is the shell's own centroid or a town that has no cities row, which is why
-- 99991796105920 left them open on purpose.
--
-- Six venues are placed by two signals each, never by name alone:
--   Illini Hillel        names Champaign, state Illinois = Champaign's region,
--                        1.0 km from it                      (was on Douglas)
--   Exile on Main Street names Champaign, state Illinois = its region
--                                                            (was on Douglas)
--   System X             names Laredo, state Texas, 5.4 km   (was on St. Augustine)
--   BeGay                names Laredo, state Texas           (was on St. Augustine)
--   Mandalay             names Chang Moi, a Chiang Mai subdistrict, 1.0 km
--                        from Chiang Mai, state Chiang Mai Province
--   Adam's Apple Chiang Mai  names Chang Phuak (subdistrict) and Chiang Mai,
--                        2.6 km from it
-- Refused on purpose: the Douglas, Michigan venues name "Douglas", whose only
-- other US row is Douglas, Arizona (2,413 km); "Wilson" matches Wilson,
-- Wyoming (2,940 km) for a North Carolina venue.
--
-- Chang Moi and Chang Phuak are subdistricts (tambon) of Mueang Chiang Mai.
-- They are registered in city_localities so city_resolve_or_create answers
-- with Chiang Mai the next time an import names them with coordinates inside
-- the radius, instead of minting another shell.
--
-- Every update is guarded on the venue still sitting on the shell, so a person's
-- later correction is never overwritten. No city row is archived, merged or
-- renamed here.
set local lock_timeout = '5s';

do $relink$
declare
  r record; v_moved int := 0;
begin
  perform set_config('app.actor', 'migration:99991797700000_city_queue_corroborated_relinks', true);
  for r in select * from (values
    ('6e5e7ff8-74b1-47d5-b27b-462619cec4bf'::uuid, 'd9e00e06-cc5b-451c-ba51-1b304313d735'::uuid, '924b6f6d-7d19-42b7-b03d-9e189d8a2b68'::uuid),
    ('ca3db6e0-80fe-46cf-80d1-461a3bdedc6c'::uuid, 'd9e00e06-cc5b-451c-ba51-1b304313d735'::uuid, '924b6f6d-7d19-42b7-b03d-9e189d8a2b68'::uuid),
    ('34e91ccb-ec1c-4a61-9bac-c757b7519647'::uuid, 'd6dfb973-c691-45d7-b6e3-b9d7e200dbb2'::uuid, '0b728eed-5768-4a8d-ac54-40da2611fd9a'::uuid),
    ('1911e15f-3bdf-43b1-90f7-deb62f172d62'::uuid, 'd6dfb973-c691-45d7-b6e3-b9d7e200dbb2'::uuid, '0b728eed-5768-4a8d-ac54-40da2611fd9a'::uuid),
    ('ff7f40de-3bdf-417f-80f5-5b21a405f407'::uuid, '6debee3c-072e-4ed1-b073-56503f6495af'::uuid, 'b39a1a89-8a9b-40e3-ac33-bfdf6a178a3f'::uuid),
    ('b9136425-e13e-4175-82b8-ee8f78370cc5'::uuid, '469f3285-54cb-4b5f-a6ce-32fb06df3b7a'::uuid, 'b39a1a89-8a9b-40e3-ac33-bfdf6a178a3f'::uuid)
  ) as t(venue_id, from_city, to_city)
  loop
    update public.venues v
       set city_id = r.to_city,
           enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('city_queue_relink', jsonb_build_object(
             'by', 'migration:99991797700000', 'from', r.from_city,
             'reason', 'venue city text and coordinates or state corroborate the target city'))
     where v.id = r.venue_id and v.city_id = r.from_city and v.duplicate_of_id is null
       and exists (select 1 from public.cities c where c.id = r.to_city and c.duplicate_of_id is null);
    if found then
      v_moved := v_moved + 1;
      insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
      values ('venue', r.venue_id, 'city_queue_corroborated_relink:v1',
              jsonb_build_object('city_id', r.from_city), jsonb_build_object('city_id', r.to_city));
    end if;
  end loop;
  raise notice 'relinked % venues', v_moved;
end $relink$;

insert into public.city_localities(country_id, locality_name, kind, municipality_name, municipality_qid,
  anchor_lat, anchor_lng, radius_m, source, note)
select c.country_id, l.name, 'quarter', 'Chiang Mai', 'Q52028', l.lat, l.lng, 2500,
  'migration:99991797700000', 'Subdistrict (tambon) of Mueang Chiang Mai; anchor from venue/shell coordinates'
from public.cities c,
  (values ('Chang Moi', 18.789::numeric, 98.994::numeric), ('Chang Phuak', 18.8015::numeric, 98.9802::numeric)) l(name, lat, lng)
where c.id = 'b39a1a89-8a9b-40e3-ac33-bfdf6a178a3f'
  and not exists (select 1 from public.city_localities x where x.country_id = c.country_id
                  and x.locality_key = public.city_name_key(l.name));

do $verify$
begin
  -- P1 no named venue is still on its shell, unless a person moved it elsewhere first.
  if exists (select 1 from public.venues v
             where (v.id, v.city_id) in (
               ('6e5e7ff8-74b1-47d5-b27b-462619cec4bf'::uuid, 'd9e00e06-cc5b-451c-ba51-1b304313d735'::uuid),
               ('ca3db6e0-80fe-46cf-80d1-461a3bdedc6c'::uuid, 'd9e00e06-cc5b-451c-ba51-1b304313d735'::uuid),
               ('34e91ccb-ec1c-4a61-9bac-c757b7519647'::uuid, 'd6dfb973-c691-45d7-b6e3-b9d7e200dbb2'::uuid),
               ('1911e15f-3bdf-43b1-90f7-deb62f172d62'::uuid, 'd6dfb973-c691-45d7-b6e3-b9d7e200dbb2'::uuid),
               ('ff7f40de-3bdf-417f-80f5-5b21a405f407'::uuid, '6debee3c-072e-4ed1-b073-56503f6495af'::uuid),
               ('b9136425-e13e-4175-82b8-ee8f78370cc5'::uuid, '469f3285-54cb-4b5f-a6ce-32fb06df3b7a'::uuid))
               and v.duplicate_of_id is null) then
    raise exception 'P1: a corroborated venue is still on its placeholder shell';
  end if;
  -- P2 both localities resolve to Chiang Mai.
  if exists (select 1 from public.cities where id = 'b39a1a89-8a9b-40e3-ac33-bfdf6a178a3f')
     and (select count(*) from public.city_localities where municipality_qid = 'Q52028'
      and locality_key in (public.city_name_key('Chang Moi'), public.city_name_key('Chang Phuak'))) < 2 then
    raise exception 'P2: Chiang Mai localities missing';
  end if;
end $verify$;
