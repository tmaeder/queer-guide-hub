-- Four archived cities still held one live venue each (CITY_GHOST_HAS_LIVE_CHILDREN, "Needs you").
-- The finding cannot close until the venue leaves the archived row, so fix the venue.
--   * The Moat Café: Harrow was archived as a district of London (disposition.resolved_to); the
--     venue was never moved. Move it to London.
--   * Laguna de Tacarigua (VE) and Isla Pinzón (EC, Galápagos): outdoor places archived parishes
--     were standing in for. No real town row exists near either, and outdoor places get no inferred
--     replacement city, so the city link is cleared (country kept).
--   * "Álava" (under "Grad Hvar", FR): a Spanish province name from an 'unknown' source with no
--     address, coordinates or description. Not a venue: archived and unlinked.
-- Every change is logged to admin_review_repairs with the previous values.

create temp table _ghost_fix (venue_id uuid, ghost_id uuid, new_city_id uuid, new_city text, archive boolean, reason text) on commit drop;
insert into _ghost_fix values
 ('e05a0745-3b34-497b-978b-deb80e345883','944c8093-327b-4062-bdf4-b15b146da5ca','bfa0a65c-b8c0-4665-8908-19e2553ae262','London',false,'ghost_city_child_moved_to_resolved_city'),
 ('018c0c3f-612c-46b2-a03e-f6aa312e5163','71b26717-0f49-49d9-920d-f66dcfb90b1b',null,null,false,'ghost_city_child_unlinked_outdoor'),
 ('cc838726-3112-4a27-9548-38f296893490','75becccc-7e6d-4ed2-a74e-ec5254805a80',null,null,false,'ghost_city_child_unlinked_outdoor'),
 ('4f95d250-464a-4179-b840-e90eac3033fa','583fc457-b217-4992-9aff-bf8ec5b527f8',null,null,true,'ghost_city_child_not_a_venue');

insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
select 'venue', v.id, f.reason,
 jsonb_build_object('city_id', v.city_id, 'city', v.city, 'review_status', v.review_status),
 jsonb_build_object('city_id', f.new_city_id, 'city', f.new_city,
   'review_status', case when f.archive then 'archived' else v.review_status end)
from _ghost_fix f join public.venues v on v.id = f.venue_id and v.city_id = f.ghost_id;

update public.venues v
set city_id = f.new_city_id, city = f.new_city,
    review_status = case when f.archive then 'archived' else v.review_status end,
    updated_at = now()
from _ghost_fix f
where v.id = f.venue_id and v.city_id = f.ghost_id;

do $verify$
begin
 if exists (select 1 from _ghost_fix f join public.venues v on v.city_id = f.ghost_id and v.duplicate_of_id is null) then
  raise exception 'an archived city still holds a live venue';
 end if;
 if exists (select 1 from public.venues v where v.id = 'e05a0745-3b34-497b-978b-deb80e345883'
            and v.city_id is distinct from 'bfa0a65c-b8c0-4665-8908-19e2553ae262') then
  raise exception 'The Moat Café is not on London';
 end if;
end $verify$;
