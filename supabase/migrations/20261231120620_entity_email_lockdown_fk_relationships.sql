-- Hotfix for 99991798713605 (entity email lockdown). Applied live 2026-12-31 because
-- venue detail pages were down; this file records it at the version prod stamped.
-- PostgREST embedded cities/countries/queer_villages from venues, organizations and
-- hotels through computed-relationship functions such as public.cities(public.venues).
-- PostgREST calls those with the WHOLE ROW of the parent table, and a whole-row
-- reference needs SELECT on every column — email included — so after the lockdown
-- every embed like venues?select=*,cities(name) failed with 42501. Real foreign keys
-- give PostgREST the same relationships without a whole-row reference. NOT VALID: no
-- table scan (orphans measured at 0 on all eight); new writes are checked. The
-- geo-spine FKs (to geo_*_profiles) are left as they are.
set local lock_timeout = '5s';

alter table public.venues add constraint venues_city_id_cities_fkey foreign key (city_id) references public.cities(id) not valid;
alter table public.venues add constraint venues_country_id_countries_fkey foreign key (country_id) references public.countries(id) not valid;
alter table public.venues add constraint venues_queer_village_id_queer_villages_fkey foreign key (queer_village_id) references public.queer_villages(id) not valid;
alter table public.organizations add constraint organizations_city_id_cities_fkey foreign key (city_id) references public.cities(id) not valid;
alter table public.organizations add constraint organizations_country_id_countries_fkey foreign key (country_id) references public.countries(id) not valid;
alter table public.hotels add constraint hotels_city_id_cities_fkey foreign key (city_id) references public.cities(id) not valid;
alter table public.hotels add constraint hotels_country_id_countries_fkey foreign key (country_id) references public.countries(id) not valid;
alter table public.hotels add constraint hotels_queer_village_id_queer_villages_fkey foreign key (queer_village_id) references public.queer_villages(id) not valid;

-- The computed relationships the FKs replace (dropped: both would make each embed ambiguous).
drop function if exists public.cities(public.venues);
drop function if exists public.countries(public.venues);
drop function if exists public.queer_villages(public.venues);
drop function if exists public.cities(public.organizations);
drop function if exists public.countries(public.organizations);
drop function if exists public.cities(public.hotels);
drop function if exists public.countries(public.hotels);
drop function if exists public.queer_villages(public.hotels);
drop function if exists public.venues(public.cities);
drop function if exists public.venues(public.queer_villages);

notify pgrst, 'reload schema';
