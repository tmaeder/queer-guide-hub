-- Café Berio, Maaßenstraße 7, Berlin: two live rows, and the café is closed.
--
-- Reported by Ralf on 2026-12-29. "Berio" (Spartacus) and "Café Berio" (GayOut)
-- are one café; the GayOut row has the nearby square as its address. The lease
-- was not renewed (taz, Berliner Zeitung, 2024). GayCities lists it as closed
-- for good in mid-September 2024; only the month is stored.
--
-- Kept: the Spartacus row (logo, phone, website). Undo the merge with
-- unmerge_venues(audit_id). closed_at and seo_indexable follow from
-- closure_status (venues_zz_closure_sync). Rows that moved are skipped.

select set_config('app.actor', 'migration:99991798564692_cafe_berio_berlin_closed', true);

do $berio$
declare
  c_keep constant uuid := 'e192c696-3e34-44bb-9a3f-8bd1419a7f32';
  c_drop constant uuid := '90dcae0b-e0d8-436f-b3fd-24aaeb42c6c7';
begin
  if exists (select 1 from public.venues k, public.venues d
              where k.id = c_keep and d.id = c_drop
                and k.duplicate_of_id is null and d.duplicate_of_id is null
                and k.city_id = d.city_id) then
    perform public._venue_merge_core(c_keep, c_drop, null);
  else
    raise notice 'skip Berio merge: a row is missing, moved or already merged';
  end if;

  update public.venues v
     set closure_status      = 'permanently_closed',
         closed_on           = date '2024-09-01',
         closed_on_precision = 'month',
         closure_source      = 'https://berlin.gaycities.com/restaurants/61503-caf%C3%A9-berio',
         name                = 'Café Berio',
         address             = case when v.address = 'Cafes' then 'Maaßenstraße 7' else v.address end,
         description         = case when v.description is null or v.description like 'Large café and restaurant on two floors in the gay area.%'
                                    then 'Café on two floors at Maaßenstraße 7 in Schöneberg, long a meeting place for the queer community. It closed in September 2024 after more than 70 years, when the lease was not renewed.'
                                    else v.description end,
         needs_attention     = false,
         updated_at          = now()
   where v.id = c_keep and v.duplicate_of_id is null
     and v.closure_status in ('open', 'unknown', 'presumed_closed');
end
$berio$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id = 'e192c696-3e34-44bb-9a3f-8bd1419a7f32'
                and duplicate_of_id is null
                and (closure_status = 'open' or closed_at is null or seo_indexable)) then
    raise exception 'P1 failed: Café Berio is still open or indexable';
  end if;
end
$verify$;
