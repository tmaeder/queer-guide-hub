-- Hide Trafick (Lausanne sex club) from signed-out visitors.
--
-- venues.safety_gated is computed by trg zzzzzz_venues_safety_gated ->
-- venue_is_safety_gated(country, city, category): high-risk location OR
-- category = 'cruising'. A direct write to safety_gated is overwritten by that
-- trigger, so category is the only lever. Trafick had absorbed a
-- category=cruising duplicate (Trafick Lausanne) while itself filed as sauna,
-- then 99991796416809 refiled it as club; both left it visible to anon.

select set_config('app.actor', 'migration:trafick_safety_gated', false);

update public.venues set category = 'cruising'
where id = 'abc3ea30-8b40-4e0c-8f6c-78af2693813d' and duplicate_of_id is null;

-- The search mirror is refreshed only when its row is rewritten, and the
-- reindex queue drains 400 rows a minute behind a backlog; the BEFORE trigger
-- on search_documents re-reads venues.safety_gated, so a touch closes the gap now.
update public.search_documents set safety_gated = true
where entity_type = 'venue' and entity_id = 'abc3ea30-8b40-4e0c-8f6c-78af2693813d';

do $verify$
begin
  -- Soft on a database without the row; hard on the state reached.
  if exists (select 1 from public.venues
             where id = 'abc3ea30-8b40-4e0c-8f6c-78af2693813d' and duplicate_of_id is null
               and not safety_gated) then
    raise exception 'Trafick is still visible to signed-out visitors';
  end if;
  if exists (select 1 from public.search_documents s join public.venues v on v.id = s.entity_id
             where s.entity_type = 'venue' and s.entity_id = 'abc3ea30-8b40-4e0c-8f6c-78af2693813d'
               and v.duplicate_of_id is null and not s.safety_gated) then
    raise exception 'Trafick is still in anonymous search';
  end if;
end
$verify$;
