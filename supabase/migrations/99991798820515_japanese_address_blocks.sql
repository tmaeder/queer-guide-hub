-- Japanese addresses can identify premises by block, without a street.
begin;
set local lock_timeout = '5s';

create function api_private.japanese_address_block(raw text)
returns text language sql immutable strict parallel safe set search_path = '' as $$
  with cleaned as (
    select translate(normalize(raw, NFKC), '−–‐－ー', '-----') as line
  )
  select case when count(*) = 1 then min(array_to_string(parts, '-')) end
  from cleaned, lateral regexp_matches(line,
    '(?<![0-9a-z-])(?:([1-9][0-9]?)(?:[ -]?ch[oō]me[ -]?|丁目|-))?([1-9][0-9]{0,2})(?:番地?|-)([1-9][0-9]{0,2})号?(?![0-9a-z-])',
    'gi') as parts
$$;
grant execute on function api_private.japanese_address_block(text) to anon, authenticated, service_role;

-- Resolve the local country key once. CHECK must not depend on a cross-table lookup.
do $migration$
declare
  jp public.countries.id%type;
  t text;
begin
  select id into strict jp from public.countries where code='JP';
  foreach t in array array['venues','organizations'] loop
    execute format($ddl$
      alter table public.%1$I drop constraint %1$s_address_parts_check,
      add constraint %1$s_address_parts_check check (
        (street is null or char_length(street) <= 200)
        and (address_extra is null or char_length(address_extra) <= 200)
        and (house_number is null or (char_length(house_number) <= 32 and (
          street is not null or (
            country_id is not null and country_id = %2$L
            and safety_gated is not true and gated_location_private is not true
            and house_number is not distinct from api_private.japanese_address_block(address)
          )
        )))
        %3$s
      ) not valid
    $ddl$, t, jp, case when t='organizations' then
      'and (not (safety_gated is true or gated_location_private is true)
            or (street is null and house_number is null and address_extra is null))'
      else '' end);
    execute format('comment on column public.%I.house_number is %L', t,
      'Local house number. Japanese block sequences may stand alone when present in the address.');
  end loop;
end $migration$;

-- Auto-fill only explicitly marked Japanese blocks on new or edited addresses.
-- Bare numeric sequences require independent confirmation before submission.
do $patch$
declare
  body text := pg_get_functiondef('api_private.fill_directory_address_parts()'::regprocedure);
  anchor text := '  select name into locality from public.cities where id=new.city_id;';
begin
  if position(anchor in body)=0 then raise exception 'Directory trigger changed'; end if;
  execute replace(body,anchor,$new$
  if cc='JP' and new.street is null and new.house_number is null
     and (tg_op='INSERT' or new.address is distinct from old.address or new.country_id is distinct from old.country_id)
     and not coalesce(new.enrichment_status ? 'private_host_listing',false)
     and normalize(new.address, NFKC) ~* '(?<![0-9a-z-])[1-9][0-9]?(丁目|[ -]?ch[oō]me)[ −–‐ー-]?[1-9][0-9]{0,2}(番地?|[−–‐ー-])[1-9][0-9]{0,2}号?(?![0-9a-z-])'
     and new.address !~* 'https?:|@|[<>]|電話|tel:'
  then
    new.house_number := api_private.japanese_address_block(new.address);
    return new;
  end if;
$new$ || anchor);
end $patch$;
commit;
