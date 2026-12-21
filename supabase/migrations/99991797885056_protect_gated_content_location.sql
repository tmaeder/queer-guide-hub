-- A gated row is publishable only after its location has been made city-level.
-- Existing rows stay quarantined until an explicit reviewed cleanup.
-- Acquire all DDL locks together. If one is busy, the subtransaction releases
-- earlier locks before retrying so concurrent joins keep progressing.
do $migration_locks$
begin
  for attempt in 1..120 loop
    begin
      lock table public.events, public.venues, public.organizations in access exclusive mode nowait;
      return;
    exception when lock_not_available then
      if attempt=120 then raise; end if;
    end;
    perform pg_sleep(0.20 + random()*0.15);
  end loop;
end;
$migration_locks$;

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

-- The signed-in map RPC runs as owner and needs the same location guard as RLS.
CREATE OR REPLACE FUNCTION public.nearby_map_points(p_lat double precision, p_lng double precision, p_radius_km double precision DEFAULT 3, p_per_type integer DEFAULT 40)
 RETURNS TABLE(kind text, id uuid, slug text, name text, latitude double precision, longitude double precision)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with b as (
    select
      (p_lat - r / 111.0)::numeric as min_lat,
      (p_lat + r / 111.0)::numeric as max_lat,
      (p_lng - r / (111.0 * greatest(cos(radians(p_lat)), 0.01)))::numeric as min_lng,
      (p_lng + r / (111.0 * greatest(cos(radians(p_lat)), 0.01)))::numeric as max_lng,
      least(greatest(coalesce(p_per_type, 40), 1), 100) as n,
      (select auth.uid()) is not null as signed_in
    from (select least(greatest(coalesce(p_radius_km, 3), 0.1), 25)::double precision as r) rr
    where p_lat between -90 and 90 and p_lng between -180 and 180
  ),
  v as (
    select 'venue'::text, v.id, v.slug, v.name, v.latitude::double precision, v.longitude::double precision
      from public.venues v, b
     where v.latitude between b.min_lat and b.max_lat
       and v.longitude between b.min_lng and b.max_lng
       and (not v.safety_gated or (b.signed_in and (v.gated_location_private
         or api_private.gated_legacy_read_is_safe(to_jsonb(v)))))
       and (b.signed_in or v.category is distinct from 'cruising')
     limit (select n from b)
  ),
  e as (
    select 'event'::text, e.id, e.slug, e.title, e.latitude::double precision, e.longitude::double precision
      from public.events e, b
     where e.latitude between b.min_lat and b.max_lat
       and e.longitude between b.min_lng and b.max_lng
       and (not e.safety_gated or (b.signed_in and (e.gated_location_private
         or api_private.gated_legacy_read_is_safe(to_jsonb(e)))))
       and e.status = 'active'
       and (e.end_date >= now() or (e.end_date is null and e.start_date >= now() - interval '12 hours'))
     limit (select n from b)
  )
  select * from v
  union all
  select * from e
$function$;

create or replace function public.listing_owner_snapshot(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_row jsonb; v_values jsonb; v_fields text[];
begin
  v_fields := public.listing_owner_fields(p_type);
  execute format('select to_jsonb(t) from public.%I t where id = $1', p_type) into v_row using p_id;
  if v_row is null or v_row->>'duplicate_of_id' is not null or v_row->>'archived_at' is not null
     or coalesce(v_row->>'status','active') not in ('active','published')
     or (p_type in ('organizations','marketplace_listings') and coalesce(v_row->>'status','active')<>'active') then
    raise exception 'Listing unavailable' using errcode = 'P0002';
  end if;
  select jsonb_object_agg(key, value) into v_values from jsonb_each(v_row) where key = any(v_fields);
  if (v_row->>'safety_gated')::boolean is true and v_values ? 'address' then
    v_values := jsonb_set(v_values,'{address}','null'::jsonb);
  end if;
  return jsonb_build_object('name',coalesce(v_row->>'name',v_row->>'title'),
    'slug',v_row->>'slug','values',v_values,'updated_at',v_row->>'updated_at');
end;
$$;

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
