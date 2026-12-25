-- Bound redaction work for wide audit payloads without changing the stored result.
create or replace function api_private.redact_gated_revision_payload(p_value jsonb)
returns jsonb
language sql immutable strict
set search_path=''
as $$
  with cleaned as materialized (
    select api_private.strip_gated_location_metadata(p_value) as value
  )
  select (cleaned.value - array['city_raw','lat_f','lng_f']) || coalesce((
    select jsonb_object_agg(key,'null'::jsonb)
    from jsonb_each(p_value)
    where key in ('city_raw','lat_f','lng_f') or not (cleaned.value ? key)
  ),'{}'::jsonb)
  from cleaned;
$$;

