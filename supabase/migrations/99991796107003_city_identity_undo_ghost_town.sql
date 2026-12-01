-- Undo city-identity settlements on ghost towns / abandoned places.
--
-- review-city-identity settled Anthracite (CA) on Q4773831, classed "ghost town, locality".
-- A ghost town is not a current settlement; decide.ts now refuses ghost town / abandoned
-- labels (alongside former/historical/defunct/dissolved). This restores the audit the
-- worker replaced (kept under city_place_audit.before) for every machine settlement with
-- such a class, so the row returns to review and is re-checked under the corrected rule.
update public.cities
set field_provenance = jsonb_set(field_provenance, '{city_place_audit}',
      field_provenance#>'{city_place_audit,before,city_place_audit}')
where field_provenance#>>'{city_place_audit,source_capture,contract}' = 'wikidata_city_identity:v1'
  and field_provenance#>>'{city_place_audit,status}' = 'settlement'
  and field_provenance#>>'{city_place_audit,classes}' ~* '(ghost town|abandoned)'
  and field_provenance#>'{city_place_audit,before,city_place_audit}' is not null;

do $verify$ begin
  if exists(select 1 from public.cities
            where field_provenance#>>'{city_place_audit,source_capture,contract}' = 'wikidata_city_identity:v1'
              and field_provenance#>>'{city_place_audit,status}' = 'settlement'
              and field_provenance#>>'{city_place_audit,classes}' ~* '(ghost town|abandoned)') then
    raise exception 'a machine settlement still rests on a ghost town class';
  end if;
end $verify$;
