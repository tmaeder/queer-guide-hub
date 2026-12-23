-- dedup_despace: pass the unaccent dictionary instead of looking it up per call.
--
-- The one-argument extensions.unaccent(text) resolves its dictionary on every
-- call. Measured on prod 2026-12-23 over the 68,551 live news titles:
-- dedup_despace took 37.6 s; the same normalisation with the dictionary passed
-- in took 22.8 s (unaccent alone 2.9 s vs ~30 s). Every dedup sweep, the
-- duplicate finders and the commit-time matchers call it per row.
--
-- Output is unchanged. Only one unaccent dictionary exists
-- (extensions.unaccent), so both forms run the same dictionary; checked on
-- 212,056 live strings (news titles, venue and city names): 0 differ. That
-- matters because seven expression indexes are built on dedup_despace
-- (idx_venues_country_despace, idx_venues_city_despace,
-- idx_events_venue_despace, idx_marketplace_domain_despace,
-- idx_cities_country_despace, idx_venues_despace_unlinked,
-- idx_merchants_despace_unlinked): a changed result would make them return
-- wrong matches, and the verify block below refuses that.
--
-- The dictionary is schema-qualified, so the function still needs no
-- search_path setting (20261211185242 removed one to avoid per-row plan
-- invalidation).
--
-- Rollback: restore the body from 20261211185242.

create or replace function public.dedup_despace(p text)
returns text
language sql
immutable parallel safe
as $function$
  select pg_catalog.regexp_replace(
           pg_catalog.lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, ''))),
           '[^a-z0-9]', '', 'g');
$function$;

do $verify$
declare
  r record;
begin
  for r in select * from (values
    ('Café  Zürich-Bar 24!', 'cafezurichbar24'),
    ('ŁÓDŹ Pride ''26',       'lodzpride26'),
    ('São Paulo',            'saopaulo'),
    ('Straße',               'strasse'),
    ('',                     ''),
    (null,                   '')
  ) t(input, expected)
  loop
    if public.dedup_despace(r.input) is distinct from r.expected then
      raise exception 'dedup_despace(%) = %, expected %', r.input, public.dedup_despace(r.input), r.expected;
    end if;
  end loop;
  -- Same result as the one-argument form on live venue and city names (a
  -- 20,000-name sample keeps db push fast; all 212,056 were checked by hand).
  if exists (
    select 1 from (select t from (select name from public.venues union all select name from public.cities) u(t)
                    limit 20000) s
     where public.dedup_despace(t) is distinct from
           pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(t, ''))), '[^a-z0-9]', '', 'g')
     limit 1) then
    raise exception 'dedup_despace output changed for a live venue or city name';
  end if;
end
$verify$;
