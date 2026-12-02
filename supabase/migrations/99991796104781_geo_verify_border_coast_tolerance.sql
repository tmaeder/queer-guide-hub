-- Geography: tolerate simplified-border and coastline error in the country check.
--
-- geo_cms_verify compares the assigned country with the Natural Earth 10m polygon that contains the
-- pin. Those polygons are generalised, so a town on a border or a coast can fall just outside its own
-- country. Measured 2026-12-01 on the 27 "country may be wrong" cases in the admin queue:
--   * 13 pins sit 0.04-1.85 km from their assigned country's outline (Thonex CH, Hondarribia ES,
--     Remerschen LU, Vilar Formoso PT, Yacuiba BO, Bagrationovsk RU, ...): the assignment is right.
--   * 2 pins hit no polygon (Stromstad SE 8 km off the outline, San Nicola di Tremiti IT 23 km, an
--     island the 10m set omits): the nearest polygon is the assigned country.
--   * 6 are territories geo_countries_equivalent already accepts (Hong Kong/CN, Puerto Rico/US,
--     Reunion/FR) but whose stored check predates that rule.
--   * 6 stay human: Sarn (filed GB, pin in Switzerland), Salinas (filed UY, pin in California), two
--     French Guiana towns (no GF polygon to check against), two records without coordinates.
--
-- The tolerance changes only the verification result, never cities.country_id, so safety gating
-- (location_is_high_risk reads the country) is untouched. It accepts the assigned country when:
--   * the pin lies in another country's polygon but within 2.5 km of the assigned country's polygon;
--   * the pin lies in no polygon and the nearest polygon, within 25 km, is the assigned country.
-- match_kind records 'border_tolerance:<polygon>' or 'coastal_tolerance' so the raw result stays
-- visible. Anything farther, or a nearer foreign coast, stays 'review' and in the human queue.
--
-- geo_cms_verify is patched from its live pg_get_functiondef with one exactly-once anchor (no
-- restatement). The 27 places are re-verified once at the end; the case closes on the next
-- review_worklist_refresh.

do $patch$
declare
 v_def text := pg_get_functiondef('api_private.geo_cms_verify(uuid)'::regprocedure);
 v_anchor text := 'select iso_a2,match_kind into v_iso,v_kind from geo_country_at(g.latitude,g.longitude);';
 v_add text := v_anchor || $add$
    if co.code is not null and (v_iso is null or not public.geo_countries_equivalent(v_iso,co.code)) then
      if (v_iso is not null and exists (
            select 1 from geo_boundaries b
            where b.boundary_kind='country' and b.iso_a2=co.code
              and ST_DWithin(b.geom::geography,
                ST_SetSRID(ST_MakePoint(g.longitude::float8,g.latitude::float8),4326)::geography, 2500)))
         or (v_iso is null and exists (
            select 1 from geo_boundaries b
            where b.boundary_kind='country' and b.iso_a2=co.code
              and ST_DWithin(b.geom::geography,
                ST_SetSRID(ST_MakePoint(g.longitude::float8,g.latitude::float8),4326)::geography, 25000))
            and (select b.iso_a2 from geo_boundaries b
                 where b.boundary_kind='country' and b.iso_a2 is not null
                   and b.geom && ST_Expand(ST_SetSRID(ST_MakePoint(g.longitude::float8,g.latitude::float8),4326), 0.5)
                 order by b.geom <-> ST_SetSRID(ST_MakePoint(g.longitude::float8,g.latitude::float8),4326)
                 limit 1) = co.code) then
        v_kind := case when v_iso is null then 'coastal_tolerance' else 'border_tolerance:'||v_iso end;
        v_iso := co.code;
      end if;
    end if;$add$;
begin
 if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
  raise exception 'geo_cms_verify anchor not found exactly once';
 end if;
 if position('border_tolerance' in v_def) > 0 then
  raise notice 'geo_cms_verify already carries the tolerance; nothing to patch';
  return;
 end if;
 execute replace(v_def, v_anchor, v_add);
end $patch$;

do $reverify$
declare r record;
begin
 for r in
  select distinct g.id
  from public.admin_review_cases ac
  join public.geo_places g on g.id = (ac.item->'meta'->>'place_id')::uuid
  join public.geo_cms_verifications v on v.place_id = g.id
  where ac.active and 'geography' = any(ac.source_keys) and ac.item->'meta' ? 'place_id'
   and g.place_type = 'city' and g.duplicate_of_id is null
   and v.status in ('review','stale') and coalesce(v.checks->>'country_match','') = 'false'
 loop
  perform api_private.geo_cms_verify(r.id);
 end loop;
end $reverify$;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('api_private.geo_cms_verify(uuid)'::regprocedure),
  '--[^' || chr(10) || ']*', '', 'g');
begin
 if position('border_tolerance' in v_src) = 0 or position('coastal_tolerance' in v_src) = 0 then
  raise exception 'P1 failed: geo_cms_verify lacks the tolerance';
 end if;
 if position(', 2500)' in v_src) = 0 or position(', 25000)' in v_src) = 0 then
  raise exception 'P2 failed: tolerance distances changed';
 end if;
 if position('update public.cities' in lower(v_src)) > 0 then
  raise exception 'P3 failed: the verifier writes cities';
 end if;
end $verify$;
