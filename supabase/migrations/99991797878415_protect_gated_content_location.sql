-- A gated row is publishable only after its location has been made city-level.
-- Existing rows stay quarantined until an explicit reviewed cleanup.
alter table public.venues alter column address drop not null;
alter table public.venues add column gated_location_private boolean not null default false;
alter table public.events add column gated_location_private boolean not null default false;
alter table public.organizations add column gated_location_private boolean not null default false;

create function api_private.strip_gated_location_metadata(p_value jsonb)
returns jsonb language plpgsql immutable strict set search_path='' as $$
begin
  if jsonb_typeof(p_value)='object' then
    return coalesce((
      select jsonb_object_agg(key,api_private.strip_gated_location_metadata(value))
      from jsonb_each(p_value)
      where regexp_replace(lower(key),'[_ -]','','g') not in
        ('address','streetaddress','addressnormalized','addressextra','street','streetname',
         'housenumber','postalcode','postcode','zip','latitude','longitude','lat','lng','lon',
         'coordinates','geometry','geocode','geocoding','location')
    ),'{}'::jsonb);
  elsif jsonb_typeof(p_value)='array' then
    return coalesce((
      select jsonb_agg(api_private.strip_gated_location_metadata(value) order by position)
      from jsonb_array_elements(p_value) with ordinality as items(value,position)
    ),'[]'::jsonb);
  end if;
  return p_value;
end;
$$;

create function api_private.gated_location_snapshot(p_row jsonb)
returns text language sql immutable strict set search_path='' as $$
  select md5(jsonb_build_array(p_row->'city_id',p_row->'address',p_row->'street',
    p_row->'house_number',p_row->'address_extra',p_row->'address_normalized',
    p_row->'postal_code',p_row->'city_raw',p_row->'latitude',p_row->'longitude',p_row->'safety_gated')::text);
$$;

create function api_private.protect_gated_location()
returns trigger language plpgsql set search_path='' as $$
declare
  payload jsonb := to_jsonb(new);
  city_lat double precision;
  city_lng double precision;
  location_key text;
  dirty_metadata text;
begin
  if tg_op='UPDATE' and old.safety_gated and not old.gated_location_private
     and not new.gated_location_private then
    -- Keep legacy cleanup paused; reject changes that could add precise data or
    -- release an unreviewed legacy location.
    if new.safety_gated is not true or
       api_private.gated_location_snapshot(payload)<>api_private.gated_location_snapshot(to_jsonb(old)) then
      raise exception 'Review the legacy gated location before changing it' using errcode='23514';
    end if;
    foreach dirty_metadata in array array['field_provenance','enrichment_status'] loop
      if payload->dirty_metadata is distinct from to_jsonb(old)->dirty_metadata
         and payload->dirty_metadata is distinct from api_private.strip_gated_location_metadata(payload->dirty_metadata) then
        raise exception 'Gated metadata must omit precise location data' using errcode='23514';
      end if;
    end loop;
    return new;
  end if;

  if new.safety_gated is not true then
    new.gated_location_private := false;
    return new;
  end if;
  foreach dirty_metadata in array array['field_provenance','enrichment_status'] loop
    if payload ? dirty_metadata then
      payload := jsonb_set(payload,array[dirty_metadata],api_private.strip_gated_location_metadata(payload->dirty_metadata));
    end if;
  end loop;

  select c.latitude,c.longitude into city_lat,city_lng from public.cities c
  where c.id=new.city_id and c.duplicate_of_id is null
    and c.latitude between -90 and 90 and c.longitude between -180 and 180
    and (c.latitude<>0 or c.longitude<>0);

  foreach location_key in array array['address','street','house_number','address_normalized','address_extra','postal_code','city_raw'] loop
    if payload ? location_key then payload := jsonb_set(payload,array[location_key],'null'); end if;
  end loop;
  payload := payload || jsonb_build_object(
    'latitude',city_lat,'longitude',city_lng,'gated_location_private',true);
  new := jsonb_populate_record(new,payload);
  return new;
end;
$$;

create trigger zzzzzzzzzzzzzz_gated_location before insert or update on public.venues
  for each row execute function api_private.protect_gated_location();
create trigger zzzzzzzzzzzzzz_gated_location before insert or update on public.events
  for each row execute function api_private.protect_gated_location();
create trigger zzzzzzzzzzzzzz_gated_location before insert or update on public.organizations
  for each row execute function api_private.protect_gated_location();

alter table public.venues add constraint venues_gated_city_only check (
  not gated_location_private or (safety_gated is true and address is null and street is null
    and house_number is null and address_normalized is null and address_extra is null and postal_code is null)
) not valid;
alter table public.events add constraint events_gated_city_only check (
  not gated_location_private or (safety_gated is true and address is null and postal_code is null)
) not valid;
alter table public.organizations add constraint organizations_gated_city_only check (
  not gated_location_private or (safety_gated is true and address is null and postal_code is null)
) not valid;

create function api_private.gated_legacy_read_is_safe(p_row jsonb)
returns boolean language plpgsql stable set search_path='' as $$
begin
  if exists (
    select 1 from unnest(array['address','street','house_number','address_extra','address_normalized','postal_code','city_raw']) col
    where nullif(btrim(p_row->>col),'') is not null
  ) then return false; end if;
  if p_row->'field_provenance' is distinct from api_private.strip_gated_location_metadata(p_row->'field_provenance')
     or p_row->'enrichment_status' is distinct from api_private.strip_gated_location_metadata(p_row->'enrichment_status')
  then return false; end if;
  if p_row->>'latitude' is null and p_row->>'longitude' is null then return true; end if;
  return exists (
    select 1 from public.cities c where c.id=(p_row->>'city_id')::uuid and c.duplicate_of_id is null
      and (c.latitude<>0 or c.longitude<>0)
      and c.latitude=(p_row->>'latitude')::double precision
      and c.longitude=(p_row->>'longitude')::double precision
  );
end;
$$;

create policy venues_hide_pending_gated_location on public.venues as restrictive for select to anon,authenticated
  using (safety_gated is not true or gated_location_private or api_private.gated_legacy_read_is_safe(to_jsonb(venues)));
create policy events_hide_pending_gated_location on public.events as restrictive for select to anon,authenticated
  using (safety_gated is not true or gated_location_private or api_private.gated_legacy_read_is_safe(to_jsonb(events)));
create policy organizations_hide_pending_gated_location on public.organizations as restrictive for select to anon,authenticated
  using (safety_gated is not true or gated_location_private or api_private.gated_legacy_read_is_safe(to_jsonb(organizations)));

create function public.preview_gated_location_cleanup(p_table text,p_after uuid default null,p_limit integer default 1000)
returns table(id uuid,fingerprint text) language plpgsql stable set search_path='' as $$
begin
  if p_table is null or p_table not in ('events','venues','organizations') then raise exception 'Unknown location table'; end if;
  return query execute format(
    'select t.id,api_private.gated_location_snapshot(to_jsonb(t)) from public.%I t
     where t.safety_gated and not t.gated_location_private and ($1 is null or t.id>$1)
     order by t.id limit $2',p_table) using p_after,greatest(1,least(coalesce(p_limit,1000),10000));
end;
$$;

create function public.apply_gated_location_cleanup(p_table text,p_report jsonb,p_apply boolean default false)
returns integer language plpgsql set search_path='' as $$
declare changed integer;
begin
  if p_apply is distinct from true then return 0; end if;
  if p_table is null or p_table not in ('events','venues','organizations') then raise exception 'Unknown location table'; end if;
  if jsonb_typeof(p_report) is distinct from 'array' or jsonb_array_length(p_report)>200 then raise exception 'Expected at most 200 reviewed report rows'; end if;
  execute format(
    'update public.%I t set gated_location_private=true
     from jsonb_to_recordset($1) as r(id uuid,fingerprint text)
     where t.id=r.id and t.safety_gated and not t.gated_location_private
       and api_private.gated_location_snapshot(to_jsonb(t))=r.fingerprint',p_table) using p_report;
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke all on function public.preview_gated_location_cleanup(text,uuid,integer), public.apply_gated_location_cleanup(text,jsonb,boolean)
  from public,anon,authenticated;
grant execute on function public.preview_gated_location_cleanup(text,uuid,integer), public.apply_gated_location_cleanup(text,jsonb,boolean)
  to service_role;
