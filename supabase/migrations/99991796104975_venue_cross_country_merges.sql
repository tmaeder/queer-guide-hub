-- Venues merged into a venue in another country (515 rows, 2026-12-01).
--
-- 411 came from a name-only bulk merge on 2026-05-09; only 20 have a venue_merge_audit
-- row, so unmerge_venues cannot replay them. Classified by evidence, never by name:
--   ALIGN  (same place; the merged-away row carried the wrong country): coordinates within
--          5 km, or the same city name, or the row's "city" is the keeper's region or
--          country ("Ontario" -> Toronto, "Colorado" -> Denver, "Florida" -> Orlando).
--          The merge is right: copy the keeper's city and country onto the merged row.
--          ~55 rows, all hand-read (Les Bains-Douches and Le Six share street addresses
--          in Nice; 40 Toronto/Denver/Fort Lauderdale bars).
--   DETACH (different places sharing a name): every other pair — no coordinates and
--          different cities (Eagle Madrid/Stuttgart, Fabrik Porto/Hamburg, Le 100 Logiques
--          Quimper/Montreal), or coordinates over 5 km apart. The merge is undone and the
--          slug redirect it created (merged row's slug -> keeper) is removed, so the
--          restored venue's page resolves to itself again.
-- Every change is logged in admin_review_repairs with the prior value.
set local lock_timeout='5s';

create temp table _xc on commit drop as
select d.id did, k.id kid, d.slug dslug, d.country_id dcountry, d.city_id dcity_id, k.country_id kcountry, k.city_id kcity_id,
 case
  when d.latitude is not null and k.latitude is not null
   then case when public.haversine_m(d.latitude,d.longitude,k.latitude,k.longitude) < 5000 then 'align' else 'detach' end
  when lower(dci.name) = lower(kci.name) then 'align'
  when lower(dci.name) = lower(kci.region_name) or lower(dci.name) = lower(kco.name) then 'align'
  else 'detach' end cls
from public.venues d
join public.venues k on k.id = d.duplicate_of_id
left join public.cities dci on dci.id = d.city_id
left join public.cities kci on kci.id = k.city_id
left join public.countries kco on kco.id = k.country_id
where d.country_id is not null and k.country_id is not null and d.country_id <> k.country_id;

insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
select 'venue', did,
 case cls when 'align' then 'venue_cross_country_merge_aligned' else 'venue_cross_country_merge_detached' end,
 jsonb_build_object('duplicate_of_id', kid, 'country_id', dcountry, 'city_id', dcity_id),
 case cls when 'align' then jsonb_build_object('duplicate_of_id', kid, 'country_id', kcountry, 'city_id', kcity_id)
          else jsonb_build_object('duplicate_of_id', null) end
from _xc;

update public.venues v set country_id = x.kcountry, city_id = x.kcity_id, updated_at = now()
 from _xc x where v.id = x.did and x.cls = 'align' and v.duplicate_of_id = x.kid;

delete from public.venue_slug_redirects r using _xc x
 where x.cls = 'detach' and r.old_slug = x.dslug and r.venue_id = x.kid;

update public.venues v set duplicate_of_id = null, updated_at = now()
 from _xc x where v.id = x.did and x.cls = 'detach' and v.duplicate_of_id = x.kid;

do $verify$ begin
 if exists(select 1 from public.venues d join public.venues k on k.id = d.duplicate_of_id
           where d.country_id is not null and k.country_id is not null and d.country_id <> k.country_id) then
  raise exception 'a venue is still merged into a venue in another country'; end if;
end $verify$;
