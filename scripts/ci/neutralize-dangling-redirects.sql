-- The snapshot copies only rows anon can read, and caps large tables, so a tag
-- entity redirect can point at a row this local DB does not have. On prod the
-- target exists and zy_validate_tag_entity_target passes; locally the same
-- trigger raises on ANY update of that tag, failing a correct tag migration
-- (#4615: "Canonical entity target does not exist"). Turn such redirects into
-- plain utility tags so the local copy is self-consistent. Loopback DB only.
set session_replication_role = replica;
update public.unified_tags t
   set publication_role = 'utility', canonical_entity_type = null, canonical_entity_id = null,
       canonical_entity_path = null, canonical_entity_reviewed_at = null
 where t.publication_role = 'entity_redirect'
   and not exists (
     select 1 from (
       select 'personality' ty, id from public.personalities where duplicate_of_id is null
       union all select 'city', id from public.cities where duplicate_of_id is null
       union all select 'country', id from public.countries where duplicate_of_id is null
       union all select 'village', id from public.queer_villages where duplicate_of_id is null
       union all select 'venue', id from public.venues where duplicate_of_id is null
       union all select 'organization', id from public.organizations where duplicate_of_id is null
       union all select 'event', id from public.events where duplicate_of_id is null
       union all select 'hotel', id from public.hotels where duplicate_of_id is null
       union all select 'community_group', id from public.community_groups where duplicate_of_id is null
     ) e where e.ty = t.canonical_entity_type and e.id = t.canonical_entity_id);

-- Capped event samples can retain a venue that the venue sample omitted.
-- Later event merges enqueue that old venue in an FK-protected quality queue.
-- Keep valid venue links; drop only references absent from this local snapshot.
update public.events e set venue_id = null
 where e.venue_id is not null
   and not exists (select 1 from public.venues v where v.id = e.venue_id);

-- geo_city_profiles is capped like the other large tables, but venues, events
-- and more reference it for every city. An update that touches such a row twice
-- in one transaction re-checks the key and fails a correct migration (#7267:
-- venues_city_id_fkey). Add an empty profile for each referenced city that the
-- sample left out; the links and all copied profiles stay as they are.
do $$
declare
  fk record;
begin
  for fk in
    select k.conrelid::regclass as source, a.attname as col
      from pg_constraint k
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     where k.contype = 'f' and cardinality(k.conkey) = 1
       and k.confrelid = to_regclass('public.geo_city_profiles')
  loop
    execute format(
      'insert into public.geo_city_profiles (place_id)
       select distinct s.%1$I from %2$s s where s.%1$I is not null
       on conflict (place_id) do nothing', fk.col, fk.source);
  end loop;
end $$;
