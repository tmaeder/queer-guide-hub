-- Re-merge venues I wrongly separated (99991796104975 detached 460 cross-country merges).
-- Spot checks found the detach wrong 3 of 3 times: the surviving copy was a Spartacus record
-- geocoded to the wrong country, while its OWN source names the other copy's city
-- ("Le 100 Logiques" filed in Montreal, sourced as Quimper). For those pairs the two rows are
-- one venue. This merges them back, keeping the correctly located copy (the one that was
-- detached) and folding the mislocated one into it, via the reversible _venue_merge_core.
-- Required for each pair: both rows still live, same despaced name, the mislocated row's
-- source names the kept row's city (4+ chars), the mislocated row was paired with ONE good row
-- only (else which one it is would be a guess), none of its own merged copies sit in another
-- country, and no human edit to either row's location. The mislocated row is first moved to
-- the good row's city (the cross-country duplicate guard requires it; its old geo is logged),
-- then merged. Prod dry run: 61 pairs, 34 s.
-- The other ~367 detached pairs are left apart: many are genuinely different venues that
-- share a name ("Eagle" Madrid vs Stuttgart).
set local lock_timeout = '5s';

create temp table _remerge_pairs on commit drop as
with d as (select r.entity_id good_id, (r.previous_value->>'duplicate_of_id')::uuid bad_id
           from public.admin_review_repairs r where r.reason = 'venue_cross_country_merge_detached'),
single as (select bad_id from d group by 1 having count(*) = 1)
select g.id good_id, b.id bad_id, g.city_id gcity, g.country_id gcountry, g.latitude glat, g.longitude glng,
  jsonb_build_object('city_id', b.city_id, 'country_id', b.country_id, 'latitude', b.latitude,
                     'longitude', b.longitude, 'duplicate_of_id', null) prev
from d join single using (bad_id)
join public.venues g on g.id = d.good_id and g.duplicate_of_id is null
join public.venues b on b.id = d.bad_id and b.duplicate_of_id is null
join public.cities c on c.id = g.city_id
where public.dedup_despace(g.name) = public.dedup_despace(b.name) and length(c.name) >= 4
  and exists (select 1 from public.venue_sources s where s.venue_id = b.id and s.payload::text ilike '%' || c.name || '%')
  and not exists (select 1 from public.venues x where x.duplicate_of_id = b.id and x.country_id is distinct from g.country_id)
  and not exists (select 1 from public.content_revisions h where h.source_table = 'venues' and h.source_id in (g.id, b.id)
                    and h.actor_kind = 'human' and h.changed_fields && array['city_id','country_id','latitude','longitude','address']);

do $remerge$ declare r record; begin
  for r in select * from _remerge_pairs loop
    update public.venues set city_id = r.gcity, country_id = r.gcountry, latitude = r.glat, longitude = r.glng,
      updated_at = now() where id = r.bad_id;
    perform public._venue_merge_core(r.good_id, r.bad_id, null);
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    values ('venue', r.bad_id, 'venue_cross_country_remerged', r.prev,
            jsonb_build_object('duplicate_of_id', r.good_id, 'city_id', r.gcity, 'country_id', r.gcountry));
  end loop;
end $remerge$;

do $verify$ begin
  if exists (select 1 from _remerge_pairs p join public.venues b on b.id = p.bad_id where b.duplicate_of_id is distinct from p.good_id) then
    raise exception 'a mislocated copy was not merged';
  end if;
end $verify$;
