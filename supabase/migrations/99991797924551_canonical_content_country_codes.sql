-- Event and venue country columns store ISO alpha-2 codes.
create or replace function api_private.sync_content_geonames_place()
returns trigger language plpgsql set search_path='' as $$
declare
  payload jsonb := to_jsonb(new);
  city_name text;
  place_id integer;
  canonical_country_id uuid;
  country_code text;
  canonical_city_id uuid;
begin
  if tg_table_name='marketplace_brands' then
    select o.city_id into canonical_city_id from public.organizations o where o.id=new.organization_id;
  else
    canonical_city_id := new.city_id;
  end if;

  select c.geonames_id,coalesce(nullif(c.name_en,''),g.name_en,c.name),c.country_id,k.code
  into place_id,city_name,canonical_country_id,country_code
  from public.cities c join public.countries k on k.id=c.country_id
  left join public.geonames_places g on g.id=c.geonames_id where c.id=canonical_city_id and c.duplicate_of_id is null;
  new.city_place_id := place_id;

  if payload ? 'city_raw' then
    if tg_op='INSERT' or payload->>'city' is distinct from to_jsonb(old)->>'city'
       or canonical_city_id is distinct from (to_jsonb(old)->>'city_id')::uuid then
      new.city_raw := coalesce(nullif(btrim(payload->>'city'),''),city_name);
    elsif new.city_raw is null then
      new.city_raw := coalesce(nullif(btrim(payload->>'city'),''),city_name);
    end if;
  end if;

  if place_id is not null then
    if payload ? 'city' then
      new := jsonb_populate_record(new,jsonb_build_object('city',city_name));
    end if;
    if payload ? 'country_id' then
      new := jsonb_populate_record(new,jsonb_build_object('country_id',canonical_country_id));
    end if;
    if payload ? 'country' then
      new := jsonb_populate_record(new,jsonb_build_object('country',country_code));
    end if;
  end if;

  return new;
end;
$$;
