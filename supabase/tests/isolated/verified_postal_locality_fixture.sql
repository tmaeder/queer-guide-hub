create schema api_private; create schema extensions; create extension unaccent with schema extensions;
create role anon; create role authenticated;
grant usage on schema api_private to anon,authenticated;
create table public.venues(id uuid primary key, gated_location_private boolean, category text);
create table public.review_queue(entity_id uuid,entity_type text,review_type text,status text,details jsonb);
create function api_private.city_link_state_receipt_conflicts(id uuid,region text) returns jsonb language sql as $$select '[]'::jsonb$$;
-- Minimal synthetic predecessor solely to exercise historical definition patch.
-- Never call the full production workflow.
create function api_private.reconcile_city_links() returns text language sql as $fn$
 select case when length(trim(n.postal_code))>=4 and exists(select 1) then 'old' else 'none' end
 from (values (null::uuid,null::text,null::text,null::text,null::text)) n(id,name,postal_code,address,region_code)
 cross join (values ('{}'::jsonb)) c(field_provenance)
$fn$;
