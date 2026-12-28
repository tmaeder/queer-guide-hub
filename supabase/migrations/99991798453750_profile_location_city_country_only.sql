-- profiles.location holds "city, country" only.
--
-- The settings field stored whatever the geocoder returned, up to a full street
-- address, and every surface that lists members reads the column. The app shortened
-- it for display, but the full text still travelled in each API response. Column
-- grants cannot help (the column is what those lists need), so the value itself is
-- shortened on write. Every reader (PostgREST, RPCs, views, old open tabs) is
-- covered, including filters such as location=ilike.*street*.
--
-- The previous text of changed rows is kept in api_private.profile_location_originals,
-- which no API role can read, so a wrongly shortened row can be put back. It is
-- deleted together with the profile.

create or replace function api_private.profile_location_short(p_location text)
returns text
language plpgsql
stable
set search_path to ''
as $function$
declare
  -- Lower-cased spellings that countries.name / name_i18n do not carry.
  c_aliases constant jsonb := '{
    "usa":"US","u.s.a.":"US","united states of america":"US","vereinigte staaten von amerika":"US",
    "uk":"GB","great britain":"GB","großbritannien":"GB","england":"GB","scotland":"GB","wales":"GB",
    "northern ireland":"GB","schottland":"GB","holland":"NL","the netherlands":"NL","nederland":"NL",
    "czech republic":"CZ","czechia":"CZ","tschechien":"CZ","tschechische republik":"CZ",
    "schweiz/suisse/svizzera/svizra":"CH","österreich":"AT","españa":"ES"
  }';
  v_text text := btrim(coalesce(p_location, ''));
  v_parts text[];
  v_last text;
  v_country uuid;
  v_words text[] := '{}';       -- parts without any digit
  v_candidates text[] := '{}';  -- parts that may be the city, in written order
  v_is_address boolean := false;
  v_part text;
  v_bare text;
  v_city text;
begin
  if v_text = '' then return null; end if;

  select coalesce(array_agg(btrim(x) order by o), '{}') into v_parts
    from unnest(string_to_array(translate(v_text, E'\n\r;', ',,,'), ',')) with ordinality u(x, o)
   where btrim(x) <> '';
  if cardinality(v_parts) = 0 then return null; end if;

  v_last := v_parts[cardinality(v_parts)];
  if cardinality(v_parts) > 1 then
    select c.id into v_country
      from public.countries c
     where lower(c.name) = lower(v_last)
        or c.code = c_aliases ->> lower(v_last)
        or exists (select 1 from jsonb_each_text(
             case when jsonb_typeof(c.name_i18n) = 'object' then c.name_i18n else '{}'::jsonb end) n
            where lower(n.value) = lower(v_last))
     order by lower(c.name) = lower(v_last) desc
     limit 1;
  end if;

  foreach v_part in array
    case when v_country is null then v_parts else v_parts[1:cardinality(v_parts) - 1] end
  loop
    if v_part ~ '[0-9]' then
      v_is_address := true;
      -- "8031 Zürich" names the town after the postcode, "Berlin 10115" before it.
      -- "Zollstrasse 59" yields "Zollstrasse", which only counts if it is a city.
      v_bare := btrim(regexp_replace(v_part, '\S*[0-9]\S*', ' ', 'g'));
      if v_bare <> '' then v_candidates := v_candidates || v_bare; end if;
    else
      v_words := v_words || v_part;
      v_candidates := v_candidates || v_part;
    end if;
  end loop;

  -- Nothing to shorten: "Berlin", "Berlin, Kreuzberg", "Portland, Oregon".
  if not v_is_address and v_country is null and cardinality(v_parts) <= 2 then
    return array_to_string(v_parts, ', ');
  end if;

  -- An address starts with its street, which is not the city even if a city of
  -- that name exists. With a single part there is no street to skip.
  if v_is_address and cardinality(v_candidates) > 1
     and (v_parts[1] !~ '^[0-9\s-]*[0-9]{4,}\s') then
    v_candidates := v_candidates[2:];
  end if;

  select u.x into v_city
    from unnest(v_candidates) with ordinality u(x, o)
   where exists (
     select 1 from public.cities c
      where (v_country is null or c.country_id = v_country)
        and (lower(c.name) = lower(u.x)
          or lower(c.name_local) = lower(u.x)
          or exists (select 1 from jsonb_each_text(
               case when jsonb_typeof(c.name_i18n) = 'object' then c.name_i18n else '{}'::jsonb end) n
              where lower(n.value) = lower(u.x))))
   -- Without a country, the town is nearer the end ("10 Main St, Springfield").
   order by case when v_country is null then -u.o else u.o end
   limit 1;

  -- A town we do not hold is kept only where the text can hardly mean anything
  -- else: "town, country" and "town, state, country". A longer or numbered text
  -- could name a street, so it keeps the country alone.
  if v_city is null and v_country is not null and not v_is_address
     and cardinality(v_words) between 1 and 2
     and v_words[1] !~* '(stra(ß|ss)e|str\.|weg|gasse|platz|allee)$|\m(street|road|avenue|lane|rue|calle|via|avenida)\M'
  then
    v_city := v_words[1];
  end if;

  if v_country is null then
    -- No country recognized: the city if we know it, else the last part when it
    -- is plain words, else nothing. Never the street.
    return coalesce(v_city, case when cardinality(v_parts) > 1 and v_last !~ '[0-9]' then v_last end);
  end if;
  return case when v_city is null then v_last else v_city || ', ' || v_last end;
end
$function$;

create or replace function api_private.tg_profile_location_short()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  new.location := api_private.profile_location_short(new.location);
  return new;
end
$function$;

revoke all on function api_private.profile_location_short(text) from public, anon, authenticated;
revoke all on function api_private.tg_profile_location_short() from public, anon, authenticated;

-- "aa": before profile_completion_recompute, which scores the stored location.
drop trigger if exists aa_profile_location_short on public.profiles;
create trigger aa_profile_location_short
  before insert or update of location on public.profiles
  for each row execute function api_private.tg_profile_location_short();

create table if not exists api_private.profile_location_originals (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  location text not null,
  shortened_at timestamptz not null default now()
);
alter table api_private.profile_location_originals enable row level security;
revoke all on api_private.profile_location_originals from public, anon, authenticated;

insert into api_private.profile_location_originals (profile_id, location)
select p.id, p.location
  from public.profiles p
 where p.location is not null
   and btrim(p.location) <> ''
   and api_private.profile_location_short(p.location) is distinct from p.location
on conflict (profile_id) do nothing;

update public.profiles p
   set location = api_private.profile_location_short(p.location)
 where p.location is not null
   and api_private.profile_location_short(p.location) is distinct from p.location;

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad
    from public.profiles p
   where p.location ~ '[0-9]' or cardinality(string_to_array(p.location, ',')) > 2;
  if v_bad <> 0 then
    raise exception 'profile_location P1 failed: % profile(s) still hold more than city and country', v_bad;
  end if;
  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.profiles'::regclass
       and tgname = 'aa_profile_location_short' and tgenabled <> 'D') then
    raise exception 'profile_location P2 failed: trigger missing';
  end if;
  if has_table_privilege('authenticated', 'api_private.profile_location_originals', 'SELECT')
     or has_table_privilege('anon', 'api_private.profile_location_originals', 'SELECT') then
    raise exception 'profile_location P3 failed: originals readable through the API';
  end if;
end
$verify$;
