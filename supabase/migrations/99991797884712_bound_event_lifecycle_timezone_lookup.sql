-- Keep calendar-day semantics without scanning pg_timezone_names for each event.
create or replace function api_private.event_location_expires_at(
  p_start timestamptz, p_end timestamptz, p_timezone text
)
returns timestamptz language plpgsql stable set search_path='' as $$
declare
  zone text := coalesce(nullif(p_timezone,''),'UTC');
begin
  if p_end is not null or p_start is null then
    return p_end;
  end if;
  return ((p_start at time zone zone) + interval '1 day') at time zone zone;
exception when invalid_parameter_value then
  return ((p_start at time zone 'UTC') + interval '1 day') at time zone 'UTC';
end;
$$;
