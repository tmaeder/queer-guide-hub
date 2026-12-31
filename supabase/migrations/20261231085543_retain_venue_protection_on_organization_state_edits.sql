-- Geo derivation recalculates country risk on state-only edits, too.
-- Reapply the primary venue's protection before gated location redaction.
create or replace trigger trg_organizations_safety_gated
 before insert or update of country_id,city_id,primary_venue_id,safety_gated,state
 on public.organizations for each row execute function public.set_org_safety_gated();
