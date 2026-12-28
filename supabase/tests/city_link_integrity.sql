-- Run in a transaction against a populated directory.
begin;
do $test$
declare us uuid; a uuid; b uuid; picker uuid;
begin
  select id into strict us from public.countries where code='US';
  insert into public.cities(name,slug,country_id,region_code,region_name,seo_indexable)
  values ('Pilot Falls','pilot-falls-'||gen_random_uuid(),us,'US-OH','Ohio',false) returning id into a;
  select city_id into picker from public.city_region_pick(array[a],'US-GA');
  if picker is not null then raise exception 'Lone namesake escaped region guard'; end if;
  insert into public.cities(name,slug,country_id,region_code,region_name,seo_indexable)
  values ('Pilot Falls','pilot-falls-'||gen_random_uuid(),us,'US-GA','Georgia',false) returning id into b;
  select city_id into picker from public.city_region_pick(array[a,b],'US-OH');
  if picker is distinct from a then raise exception 'Exact region failed'; end if;
  select city_id into picker from public.city_region_pick(array[a,b],null);
  if picker is not null then raise exception 'Ambiguous name matched'; end if;
  update public.cities set field_provenance='{"city_place_audit":{"status":"reference_only"}}' where id=b;
  select city_id into picker from public.city_region_pick(array[b],'US-GA');
  if picker is not null then raise exception 'Reference-only record matched'; end if;
  if not api_private.admin_review_needs_human(array['general-review'],
    '{"meta":{"review_type":"city_link_conflict"}}','integrity','ready',false) then
    raise exception 'Review was hidden'; end if;
  if has_function_privilege('authenticated','api_private.reconcile_city_links()','execute')
    or has_function_privilege('anon','api_private.city_link_conflicts()','execute') then
    raise exception 'Unexpected client access'; end if;
end
$test$;
rollback;

