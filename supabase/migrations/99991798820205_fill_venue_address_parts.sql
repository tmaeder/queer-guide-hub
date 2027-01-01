-- Organisation locations use venues. Standalone organisation addresses need
-- the same fields. Never allow derived fields on a gated organisation.
begin;
set local lock_timeout = '5s';
alter table public.organizations
  add column street text,
  add column house_number text,
  add column address_extra text,
  add constraint organizations_address_parts_check check (
    char_length(street) <= 200 and char_length(address_extra) <= 200
    and (house_number is null or (street is not null and char_length(house_number) <= 32))
    and (not (safety_gated is true or gated_location_private is true)
         or (street is null and house_number is null and address_extra is null))
  );
create trigger trg_venues_address_parts before insert or update on public.organizations
  for each row execute function public.venues_normalize_address_parts();
-- Only consume locality text already represented by other fields. Unknown
-- tails must retain free-text display, since street enables formatted display.
create function api_private.directory_address_parts(
  raw_address text, cc text, locality text, region text, postal text, country_name text,
  out street text, out house_number text, out address_extra text
) returns record language plpgsql immutable set search_path = '' as $$
declare
  -- Same order as _shared/street-number-order.ts, excluding block addresses.
  first_number boolean := cc = any(string_to_array(
    'AD AE AG AM AS AU AZ BB BD BF BH BJ BL BM BN BZ CA CC CD CG CI CK CX DJ DM DZ EG FJ FK FM FR GA GB GF GG GH GI GM GN GP GS GU GY HK HM IE IM IN IO JE JM KE KH KN KY LA LB LK LS LU MA MC MF MG MH MM MP MQ MR MS MT MU MV MW MY NA NC NF NG NR NU NZ OM PF PG PH PK PM PR RE RW SA SC SG SH SL SN TC TF TG TK TM TN TO TT TV TZ UG UK UM US VG VI VN WF XC XK YE YT ZA ZM ZW',' '));
  parts text[];
  line text;
  piece text;
  tail text;
  matches text[];
  road text;
  num text;
  extra text;
  number_pattern constant text := '([0-9]{1,5}[a-z]?([-–/][0-9]{1,5}[a-z]?)?)';
begin
  if nullif(trim(raw_address),'') is null or length(raw_address)>600
     or cc is null or cc in ('JP','KR') or raw_address ~* '[@<>{}|�]|https?:|\m(postfach|p\.? *o\.? *box|case postale|apartado|corner|c/o)\M'
  then return; end if;
  parts := regexp_split_to_array(trim(raw_address), '\s*[,\r\n]+\s*');
  line := parts[1];
  parts := parts[2:];
  if first_number and line ~* ('^'||number_pattern||'$') and parts[1] is not null then
    line := line || ' ' || parts[1];
    parts := parts[2:];
  elsif cc in ('AR','BO','CL','CO','CR','EC','ES','GT','IT','MX','PA','PE','PY','UY','VE','PT','BR')
    and parts[1] ~* ('^'||number_pattern||'$') and line !~ '[0-9]'
    and parts[1] is distinct from postal then
    line := line || ' ' || parts[1];
    parts := parts[2:];
  end if;

  foreach piece in array parts loop
    if piece ~* '^(suite|ste|unit|apt|apartment|flat|floor|level|room|piso|planta|hinterhaus|vorderhaus|[0-9]+(st|nd|rd|th) floor|[0-9]+\.? *OG)\M|^# *[0-9]' then
      extra := concat_ws(', ',extra,piece);
      continue;
    end if;
    tail := lower(piece);
    if tail = lower(country_name) or tail = lower(cc) or (cc='US' and tail in ('usa','united states')) then continue; end if;
    tail := trim(replace(tail,lower(coalesce(postal,'')),''));
    if tail = lower(locality) or tail = lower(region) or tail = ''
      or (cc in ('US','CA') and tail ~ '^[a-z]{2}$') then continue; end if;
    return;
  end loop;

  if first_number then
    matches := regexp_match(line, '^'||number_pattern||'\s+(.+)$','i');
    num := matches[1];
    road := matches[3];
    matches := regexp_match(road,'^(.+)\s+((suite|ste\.?|apt\.?|unit|#) *[[:alnum:]-]+)$','i');
    if matches is not null then
      road := matches[1];
      extra := concat_ws(', ',matches[2],extra);
    end if;
  else
    matches := regexp_match(line, '^(.+)\s+'||number_pattern||'$','i');
    road := regexp_replace(matches[1],'\s+(no|nr|nº|n°|#)[.:]?$','','i');
    num := matches[2];
    if road ~ '^[0-9]' then return; end if;
  end if;

  -- A named street without a building number is still useful.
  if road is null and line !~ '[0-9]' and line ~* '^.+(strasse|straße|str\.|gasse|weg|platz|laan|straat| street| road| avenue| lane| boulevard| drive)$' then
    road := line;
  end if;
  if road is null or length(road) not between 3 and 120 or length(extra)>200
    or road !~ '[[:alpha:]]{2}' or road ~ '[()#]|[0-9]{4,}'
    or road ~* '^(street|avenue|road|drive|lane|boulevard|rue|calle|avenida|strasse|straße|platz|suite|unit|floor|level|box)$|\m(at|floor|suite|unit|apt|km|post office box|mah)\M|\m(no|nr)\.? *[0-9]'
    or lower(road) in (lower(coalesce(locality,'')),lower(coalesce(region,'')),lower(coalesce(country_name,'')))
    or num = postal or (num ~ '^[0-9]{4,}$' and road !~* '\m(st|street|ave|avenue|rd|road|way|dr|drive|blvd|boulevard|ln|lane|hwy|highway|pkwy|parkway|rue|route|calle|avenida|av|rua|via)\M') then return; end if;
  street := trim(road);
  house_number := num;
  address_extra := extra;
end $$;
create function api_private.fill_directory_address_parts()
returns trigger language plpgsql set search_path = '' as $$
declare
  parsed record;
  cc text;
  country_name text;
  locality text;
begin
  if new.safety_gated or new.gated_location_private or new.country_id is null
     or nullif(trim(new.address),'') is null or new.duplicate_of_id is not null
     or (new.street is not null and new.house_number is not null and new.address_extra is not null) then return new; end if;
  if tg_op='UPDATE' and row(new.address,new.street,new.house_number,new.address_extra,new.postal_code,new.country_id,new.city_id,new.state,new.duplicate_of_id)
    is not distinct from row(old.address,old.street,old.house_number,old.address_extra,old.postal_code,old.country_id,old.city_id,old.state,old.duplicate_of_id)
    then return new; end if;
  select code,name into cc,country_name from public.countries where id=new.country_id;
  select name into locality from public.cities where id=new.city_id;
  if tg_table_name='venues' then locality := coalesce(locality,new.city); end if;
  parsed := api_private.directory_address_parts(new.address,cc,locality,new.state,
    coalesce(nullif(trim(new.postal_code),''),public.embedded_postal_from_address(new.address,cc)),country_name);
  if parsed.street is null or (new.street is not null and lower(new.street)<>lower(parsed.street))
     or (new.house_number is not null and new.house_number is distinct from parsed.house_number) then return new; end if;
  new.street := coalesce(new.street,parsed.street);
  new.house_number := coalesce(new.house_number,parsed.house_number);
  new.address_extra := coalesce(new.address_extra,parsed.address_extra);
  return new;
end $$;
-- After stale parts are cleared, before spelling and private-address checks.
create trigger trg_venues_fill_address_parts before insert or update on public.venues
  for each row execute function api_private.fill_directory_address_parts();
create trigger trg_venues_fill_address_parts before insert or update on public.organizations
  for each row execute function api_private.fill_directory_address_parts();
create trigger trg_venues_zz_street_spelling before insert or update on public.organizations
  for each row execute function public.venues_street_spelling();
grant execute on function api_private.directory_address_parts(text,text,text,text,text,text)
  to anon, authenticated, service_role;
commit;
