-- Make the *_hide_pending_gated_location policies cheap without changing what
-- they allow.
--
-- The policies (99991797885056) call
--   api_private.gated_legacy_read_is_safe(to_jsonb(<table>.*))
-- for every safety_gated row that is not yet gated_location_private, which
-- today is all of them (~52k venues). to_jsonb() of the whole row detoasts every
-- wide column; the signed-in /map venue query spent 3.7 s of 4.35 s here.
--
-- Two changes, both equivalent:
-- 1. The function only reads address, street, house_number, address_extra,
--    address_normalized, postal_code, city_raw, field_provenance,
--    enrichment_status, latitude, longitude and city_id. It now receives an
--    object with exactly the columns of that list the table has. A column the
--    table lacks is absent from to_jsonb(row) too (venues has no
--    field_provenance), so the function sees the same values.
-- 2. The function's first step returns false when any of the address-like
--    columns is non-blank after btrim. The policy now tests that first in plain
--    SQL, so those rows never build the object at all.
--
-- Verified on prod before this file: every gated row that passes the address
-- test (venues 293, events 141, organizations 406) gives the same result with
-- the old and new input; every gated event (6) and organization (344) that
-- fails it is also rejected by the old check; and a 3,000-row venue batch
-- across both paths had 0 mismatches.

do $$
declare
  attempt int;
begin
  for attempt in 1..20 loop
    begin
      perform set_config('lock_timeout', '2s', true);

      alter policy venues_hide_pending_gated_location on public.venues
        using (safety_gated is not true or gated_location_private or (
          nullif(btrim(address), '') is null and nullif(btrim(street), '') is null
          and nullif(btrim(house_number), '') is null and nullif(btrim(address_extra), '') is null
          and nullif(btrim(address_normalized), '') is null and nullif(btrim(postal_code), '') is null
          and nullif(btrim(city_raw), '') is null
          and api_private.gated_legacy_read_is_safe(jsonb_build_object(
            'address', address, 'street', street, 'house_number', house_number,
            'address_extra', address_extra, 'address_normalized', address_normalized,
            'postal_code', postal_code, 'city_raw', city_raw,
            'enrichment_status', enrichment_status,
            'latitude', latitude, 'longitude', longitude, 'city_id', city_id))));

      alter policy events_hide_pending_gated_location on public.events
        using (safety_gated is not true or gated_location_private or (
          nullif(btrim(address), '') is null and nullif(btrim(postal_code), '') is null
          and nullif(btrim(city_raw), '') is null
          and api_private.gated_legacy_read_is_safe(jsonb_build_object(
            'address', address, 'postal_code', postal_code, 'city_raw', city_raw,
            'field_provenance', field_provenance, 'enrichment_status', enrichment_status,
            'latitude', latitude, 'longitude', longitude, 'city_id', city_id))));

      alter policy organizations_hide_pending_gated_location on public.organizations
        using (safety_gated is not true or gated_location_private or (
          nullif(btrim(address), '') is null and nullif(btrim(postal_code), '') is null
          and nullif(btrim(city_raw), '') is null
          and api_private.gated_legacy_read_is_safe(jsonb_build_object(
            'address', address, 'postal_code', postal_code, 'city_raw', city_raw,
            'field_provenance', field_provenance, 'enrichment_status', enrichment_status,
            'latitude', latitude, 'longitude', longitude, 'city_id', city_id))));
      exit;
    exception when lock_not_available then
      if attempt = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$$;

-- The function's address list must still be the list the policies pre-check, or
-- the short-circuit could reject a row the function would allow.
do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('api_private.gated_legacy_read_is_safe(jsonb)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($q$array['address','street','house_number','address_extra','address_normalized','postal_code','city_raw']$q$ in v_src) = 0 then
    raise exception 'gated_legacy_read_is_safe address list changed; re-derive the policy pre-checks';
  end if;
  if exists (select 1 from pg_policy where polname like '%hide_pending_gated_location'
             and pg_get_expr(polqual, polrelid) like '%to_jsonb(%') then
    raise exception 'a gated-location policy still passes the whole row';
  end if;
end
$verify$;
