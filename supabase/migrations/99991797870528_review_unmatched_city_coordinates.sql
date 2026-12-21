-- Keep geocoder misses on the existing human review worklist.
create function public.record_city_map_coordinate_review(
  p_city_id uuid, p_expected_row_version text, p_reason text, p_candidates jsonb
)
returns text
language plpgsql security definer
set search_path = ''
as $function$
declare
  city public.cities%rowtype;
  review_details jsonb;
begin
  if p_reason is null or p_reason not in ('ambiguous_match', 'no_verified_match', 'missing_identity')
     or jsonb_typeof(p_candidates) is distinct from 'array' or jsonb_array_length(p_candidates) > 6 then
    raise exception 'Invalid city coordinate evidence' using errcode = '22023';
  end if;

  select c.* into city from public.cities c
  join api_private.cities_directory_members m on m.city_id = c.id and m.listed
  where c.id = p_city_id and (c.latitude is null or c.longitude is null)
  for no key update of c;
  if not found then return 'unavailable'; end if;
  if (select xmin::text from public.cities where id = p_city_id) is distinct from p_expected_row_version then
    return 'stale';
  end if;

  review_details := jsonb_build_object(
    'source', 'city-map-geocode', 'reason', p_reason, 'city_name', city.name,
    'region', city.region_name, 'country', (select name from public.countries where id = city.country_id),
    'candidates', p_candidates, 'checked_at', now(),
    'note', case p_reason
      when 'ambiguous_match' then 'More than one place matched. Verify the location and save its coordinates.'
      when 'missing_identity' then 'City name or country was missing. Check the place and save its coordinates.'
      else 'No location could be verified. Check a reliable source and save the coordinates.'
    end
  );

  -- All producers hold the city lock, so retries update the same pending row.
  update public.review_queue q set details = q.details || review_details
  where q.entity_type = 'city' and q.entity_id = p_city_id
    and q.review_type = 'city_map_coordinates_unresolved' and q.status = 'pending';
  if not found then
    insert into public.review_queue (entity_type, entity_id, review_type, details)
    values ('city', p_city_id, 'city_map_coordinates_unresolved', review_details);
  end if;
  return 'queued';
end
$function$;

revoke all on function public.record_city_map_coordinate_review(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_city_map_coordinate_review(uuid, text, text, jsonb) to service_role;

create function api_private.resolve_city_map_coordinate_review(p_city_id uuid, p_resolution text)
returns void
language sql
set search_path = ''
as $function$
  update public.review_queue q
  set status = 'resolved', resolved_at = now(),
      details = q.details || jsonb_build_object('resolution', p_resolution)
  where q.entity_type = 'city' and q.entity_id = p_city_id
    and q.review_type = 'city_map_coordinates_unresolved' and q.status = 'pending';
$function$;

revoke all on function api_private.resolve_city_map_coordinate_review(uuid, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION api_private.record_city_directory_coordinates()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.latitude is not null and new.longitude is not null then
    perform api_private.resolve_city_map_coordinate_review(new.id, 'coordinates_saved');
  end if;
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

CREATE OR REPLACE FUNCTION api_private.queue_city_map_geocode_on_listing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not new.listed then
    perform api_private.resolve_city_map_coordinate_review(new.city_id, 'city_unlisted');
  elsif tg_op = 'INSERT' or not old.listed then
    perform api_private.enqueue_city_map_geocode(new.city_id);
  end if;
  return null;
end
$function$;

create or replace trigger queue_city_map_geocode_on_listing
after insert or update of listed on api_private.cities_directory_members
for each row execute function api_private.queue_city_map_geocode_on_listing();

create function api_private.keep_unresolved_city_coordinate_review()
returns trigger
language plpgsql security definer
set search_path = ''
as $function$
begin
  if exists (
    select from api_private.cities_directory_members m
    join public.cities c on c.id = m.city_id
    where m.city_id = old.entity_id and m.listed
      and (c.latitude is null or c.longitude is null)
  ) and (new.status <> 'rejected' or auth.uid() is null) then
    raise exception 'Save latitude and longitude in the city editor before resolving this review.'
      using errcode = '23514';
  end if;
  return new;
end
$function$;

revoke all on function api_private.keep_unresolved_city_coordinate_review() from public, anon, authenticated;

create trigger keep_unresolved_city_coordinate_review
before update of status on public.review_queue
for each row when (old.entity_type = 'city' and old.review_type = 'city_map_coordinates_unresolved'
  and old.status = 'pending' and new.status <> 'pending')
execute function api_private.keep_unresolved_city_coordinate_review();

do $worklist$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure);
  anchor := $anchor$when coalesce(p_work_stage, '') = 'research' then null$anchor$;
  if position(anchor in definition) = 0 then raise exception 'Review worklist classifier changed'; end if;
  execute replace(definition, anchor, $patch$when p_item #>> '{meta,review_type}' = 'city_map_coordinates_unresolved' then 'machine_failed'
  $patch$ || anchor);

  definition := pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  anchor := $anchor$where wl.work_stage = 'blocked'$anchor$;
  if position(anchor in definition) = 0 then raise exception 'Review default-deny selector changed'; end if;
  execute replace(definition, anchor, anchor || $patch$
   and coalesce(wl.item #>> '{meta,review_type}', '') <> 'city_map_coordinates_unresolved'$patch$);
end
$worklist$;

notify pgrst, 'reload schema';
