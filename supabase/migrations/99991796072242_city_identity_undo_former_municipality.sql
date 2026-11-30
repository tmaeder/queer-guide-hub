-- Undo one false city-identity settlement.
--
-- review-city-identity settled Sainte-Luce-sur-Mer (CA) on Q112836835, whose classes are
-- "administrative sector" and "former municipality": the shared class guard accepted the
-- word municipality. A dissolved unit is not a current city, and decide.ts now refuses
-- former/historical/defunct/dissolved labels. This restores the audit the worker replaced
-- (kept under city_place_audit.before), so the row returns to the review queue and the
-- worker re-checks it with the corrected rule. The other 4 settlements were read and are
-- current settlements. Guarded on the QID, so a later human decision is never overwritten.
update public.cities
set field_provenance = jsonb_set(field_provenance, '{city_place_audit}',
      field_provenance#>'{city_place_audit,before,city_place_audit}')
where id = '09d6a951-82d1-4b39-ba31-93ef9ea6c70e'
  and field_provenance#>>'{city_place_audit,source_capture,qid}' = 'Q112836835'
  and field_provenance#>'{city_place_audit,before,city_place_audit}' is not null;

insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
select 'city', '09d6a951-82d1-4b39-ba31-93ef9ea6c70e', 'autonomy_city_identity_reverted',
  jsonb_build_object('qid','Q112836835','classes',jsonb_build_array('administrative sector','former municipality')),
  jsonb_build_object('status', field_provenance#>>'{city_place_audit,status}')
from public.cities where id = '09d6a951-82d1-4b39-ba31-93ef9ea6c70e'
  and field_provenance#>>'{city_place_audit,status}' is distinct from 'settlement';

do $verify$ begin
  if exists(select 1 from public.cities
            where field_provenance#>>'{city_place_audit,source_capture,qid}' = 'Q112836835'
              and field_provenance#>>'{city_place_audit,status}' = 'settlement') then
    raise exception 'Sainte-Luce-sur-Mer still settled on a former municipality';
  end if;
end $verify$;
