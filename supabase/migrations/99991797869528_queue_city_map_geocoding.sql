-- First directory inclusion queues a city-level lookup through the existing runner.
create function api_private.enqueue_city_map_geocode(p_city_id uuid)
returns void
language sql
set search_path = ''
as $function$
  insert into public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  select 'invoke_function', 'city-map-geocode:' || c.id,
    jsonb_build_object(
      'function', 'city-map-geocode',
      'body', jsonb_build_object('city_id', c.id),
      'timeout_ms', 30000
    ),
    3, 120, 60
  from public.cities c
  join api_private.cities_directory_members m on m.city_id = c.id and m.listed
  where c.id = p_city_id and (c.latitude is null or c.longitude is null)
  on conflict (dedupe_key)
    where status in ('queued', 'running') and dedupe_key is not null
  do nothing;
$function$;

revoke all on function api_private.enqueue_city_map_geocode(uuid) from public, anon, authenticated;

create function api_private.queue_city_map_geocode_on_listing()
returns trigger
language plpgsql security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' or not old.listed then
    perform api_private.enqueue_city_map_geocode(new.city_id);
  end if;
  return null;
end
$function$;

revoke all on function api_private.queue_city_map_geocode_on_listing() from public, anon, authenticated;

create trigger queue_city_map_geocode_on_listing
after insert or update of listed on api_private.cities_directory_members
for each row when (new.listed)
execute function api_private.queue_city_map_geocode_on_listing();

-- Coordinate changes are visible to open directory tabs before the bulk refresh.
create function api_private.record_city_directory_coordinates()
returns trigger
language plpgsql security definer
set search_path = ''
as $function$
begin
  if exists (select from api_private.cities_directory_members where city_id = new.id and listed) then
    insert into api_private.cities_directory_changes (city_id) values (new.id)
    on conflict (city_id) do update set change_id = excluded.change_id;

    if current_setting('app.cities_directory_notified', true) is distinct from '1' then
      perform set_config('app.cities_directory_notified', '1', true);
      perform realtime.send('{}'::jsonb, 'directory_changed', 'cities-directory', false);
    end if;
  end if;
  return null;
end
$function$;

revoke all on function api_private.record_city_directory_coordinates() from public, anon, authenticated;

create trigger record_city_directory_coordinates
after update of latitude, longitude on public.cities
for each row when ((old.latitude, old.longitude) is distinct from (new.latitude, new.longitude))
execute function api_private.record_city_directory_coordinates();

do $backfill$
begin
  perform api_private.enqueue_city_map_geocode(c.id)
  from api_private.cities_directory_members m
  join public.cities c on c.id = m.city_id
  where m.listed and (c.latitude is null or c.longitude is null);
end
$backfill$;
