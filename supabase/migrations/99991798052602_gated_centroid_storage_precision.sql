-- Content coordinates round arbitrary-precision city centroids to eight decimal places.
create or replace function api_private.gated_legacy_read_is_safe(p_row jsonb)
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
      and abs(c.latitude::double precision-(p_row->>'latitude')::double precision)<=0.00000001
      and abs(c.longitude::double precision-(p_row->>'longitude')::double precision)<=0.00000001
  );
end;
$$;

