-- Zipolite and Puerto Ángel (Oaxaca, MX): fill the timezone on both city rows.
--
-- 99991797746858_zipolite_city was written to create Zipolite with timezone
-- America/Mexico_City. Between writing and merging, the location-fill job
-- created its own Zipolite row (2026-12-19 15:50, data_source
-- 'location-fill', timezone NULL). The migration correctly reused that row
-- instead of minting a duplicate, so its insert, and the timezone in it,
-- never ran. The 20 venues now linked to Zipolite therefore have no zone, and
-- "open now" cannot be computed for them.
--
-- Puerto Ángel (b774742d), whose coordinates the same migration corrected,
-- carries no timezone either.
--
-- Oaxaca keeps Central time all year (Mexico dropped DST in 2022). Fill only
-- when empty; never overwrite a value someone set since.

do $$
begin
  perform set_config('app.actor', 'migration:99991797762506_zipolite_timezone', true);

  update public.cities
     set timezone = 'America/Mexico_City'
   where id in ('21647c2d-ba52-4a16-bc57-1065381bb232', 'b774742d-fd43-4a3f-8ec8-cf2b827e2169')
     and duplicate_of_id is null
     and timezone is null;
end
$$;

do $verify$
begin
  if exists (select 1 from public.cities
              where id in ('21647c2d-ba52-4a16-bc57-1065381bb232', 'b774742d-fd43-4a3f-8ec8-cf2b827e2169')
                and duplicate_of_id is null
                and timezone is null) then
    raise exception 'zipolite / puerto angel: timezone still empty';
  end if;
end
$verify$;
