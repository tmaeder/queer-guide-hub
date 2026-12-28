-- The current source's explicit state is evidence, not an editable value to
-- overwrite merely because a generalized administrative polygon disagrees.
-- Keep these state-only corrections in review; source-corroborated relinking
-- and all existing review/visibility guards remain unchanged.
create or replace function api_private.city_link_state_receipt_conflicts(p_venue uuid,p_expected_region text)
returns jsonb language sql stable set search_path='' as $fn$
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'receipt_id',s.id,'source',s.source_slug,
    'receipt_hash',s.payload_hash,'field',f.field,'asserted_region',r.region_code
  )) order by s.id,f.field,r.region_code),'[]'::jsonb)
 from public.venues v join public.countries k on k.id=v.country_id
 join public.venue_sources s on s.venue_id=v.id
 cross join lateral (values
  ('normalized.location.state',s.payload#>'{normalized,location,state}'),
  ('normalized.location.state_code',s.payload#>'{normalized,location,state_code}'),
  ('normalized.location.region',s.payload#>'{normalized,location,region}'),
  ('normalized.location.region_code',s.payload#>'{normalized,location,region_code}'),
  ('normalized.state',s.payload#>'{normalized,state}'),
  ('normalized.region_code',s.payload#>'{normalized,region_code}'),
  ('raw.state',s.payload#>'{raw,state}'),
  ('raw.state_code',s.payload#>'{raw,state_code}'),
  ('raw.region',s.payload#>'{raw,region}'),
  ('raw.region_code',s.payload#>'{raw,region_code}'),
  ('raw.location.state',s.payload#>'{raw,location,state}'),
  ('raw.location.region',s.payload#>'{raw,location,region}'),
  ('raw.location.region_code',s.payload#>'{raw,location,region_code}'),
  ('raw.address.addressRegion',s.payload#>'{raw,address,addressRegion}'),
  ('raw.location.address.addressRegion',s.payload#>'{raw,location,address,addressRegion}'),
  ('raw.jsonLd.address.addressRegion',s.payload#>'{raw,jsonLd,address,addressRegion}'),
  ('raw.jsonLd.location.address.addressRegion',s.payload#>'{raw,jsonLd,location,address,addressRegion}')
 ) f(field,value)
 cross join lateral (select public.resolve_region_code(k.code,f.value#>>'{}') region_code) r
 where v.id=p_venue and v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
   and p_expected_region is not null and jsonb_typeof(f.value)='string'
   and nullif(trim(f.value#>>'{}'),'') is not null and r.region_code is not null
   and r.region_code<>p_expected_region
   and r.region_code<>coalesce(public.geo_subdivision_root(p_expected_region),p_expected_region);
$fn$;
revoke all on function api_private.city_link_state_receipt_conflicts(uuid,text) from public,anon,authenticated,service_role;

-- Patch the current mapping-groups reconciler after its existing supported
-- relink construction. A contradictory receipt invalidates only the proposed
-- state-only write. Keep the review result, append durable source identity to
-- the evidence fingerprint, and do not disclose addresses/coordinates/URLs.
-- Never invoke reconciliation or modify already-written states here.
do $patch$
declare d text; code text; r record;
begin
 d:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 code:=regexp_replace(pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure),'--[^' || chr(10) || ']*','','g');
 for r in select * from (values
 ($a$  for f in select s.*,(select city from public.venues where id=s.entity) previous_city from pg_temp.city_link_scan s$a$,
  $b$  alter table pg_temp.city_link_scan add column state_source_conflicts jsonb;
  with state_receipts as materialized (
    select s.entity,api_private.city_link_state_receipt_conflicts(s.entity,c.region_code) conflicts
    from pg_temp.city_link_scan s join public.cities c on c.id=s.linked
    where s.kind='venue' and not s.restricted and s.issue='region conflict'
      and s.candidate is null and s.new_state is not null
  )
  update pg_temp.city_link_scan s set new_state=null,state_source_conflicts=h.conflicts,
    evidence=md5(concat_ws('|',s.evidence,'source_state_conflict:v1',h.conflicts::text))
  from state_receipts h where s.kind='venue' and s.entity=h.entity and h.conflicts<>'[]'::jsonb;

  for f in select s.*,(select city from public.venues where id=s.entity) previous_city from pg_temp.city_link_scan s$b$),
 ($a$        and v.updated_at<=transaction_timestamp()$a$,
  $b$        and v.updated_at<=transaction_timestamp()
        and (f.new_state is null or f.candidate is not null
          or api_private.city_link_state_receipt_conflicts(v.id,c.region_code)='[]'::jsonb)$b$),
 ($a$          and v.state is not distinct from coalesce(f.new_state,f.old_state) and not v.safety_gated
      ) then raise exception 'Location changed during correction'; end if;$a$,
  $b$          and v.state is not distinct from coalesce(f.new_state,f.old_state) and not v.safety_gated
      ) then raise exception 'Location changed during correction'; end if;
      if f.new_state is not null and f.candidate is null and exists(
        select 1 from public.venues v join public.cities c on c.id=v.city_id
        where v.id=f.entity and api_private.city_link_state_receipt_conflicts(v.id,c.region_code)<>'[]'::jsonb
      ) then raise exception 'Explicit source state changed during correction'; end if;$b$),
 ($a$select kind,entity,issue,linked,expected,restricted,evidence,'{}'::jsonb extra from pg_temp.city_link_scan$a$,
  $b$select kind,entity,issue,linked,expected,restricted,evidence,
      jsonb_strip_nulls(jsonb_build_object('source_state_conflicts',state_source_conflicts)) extra from pg_temp.city_link_scan$b$)
 ) as x(anchor,replacement)
 loop
  if position(r.replacement in code)>0 then continue; end if;
  if (length(code)-length(replace(code,r.anchor,'')))/length(r.anchor)<>1
    or (length(d)-length(replace(d,r.anchor,'')))/length(r.anchor)<>1 then
   raise exception 'City-link mapping reconciler anchor changed';
  end if;
  d:=replace(d,r.anchor,r.replacement);
  code:=regexp_replace(d,'--[^' || chr(10) || ']*','','g');
 end loop;
 execute d;
end;
$patch$;
