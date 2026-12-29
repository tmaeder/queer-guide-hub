-- Retire only a stale, now-matching, individual city-coordinate detector
-- finding. This is not a source verification or publication approval. It
-- deliberately covers less than the daily reconcile_city_links scanner.
-- Never alter the city, its canonical status, visibility, source evidence or
-- another review row. A new/ambiguous conflict stays in review.
create or replace function api_private.city_boundary_recheck_snapshot(p_review_id uuid)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare v record; b record; pt extensions.geometry; hits integer; proof text;
begin
 select q.id,q.details,q.created_at,q.xmin::text as review_version,
   c.id as city_id,c.updated_at,c.xmin::text as city_version,
   c.latitude,c.longitude,c.region_code,k.code
 into v
 from public.review_queue q
 join public.cities c on c.id=q.entity_id
 join public.countries k on k.id=c.country_id
 where q.id=p_review_id and q.entity_type='city' and q.review_type='city_link_conflict'
   and q.status='pending' and q.details->'restricted'='false'::jsonb
   and q.details->>'reason' in ('city region boundary','city country boundary')
   and not (q.details ?| array['member_ids','member_count','mapping_source','auto_closed'])
   and q.details->>'city_id'=c.id::text
   and q.details->>'linked_region'=c.region_code
   and q.details->>'evidence' ~ '^[0-9a-f]{32}$'
   and c.updated_at>q.created_at
   and c.duplicate_of_id is null and c.shell_status='real'
   and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and c.latitude between -90 and 90 and c.longitude between -180 and 180
   and (c.latitude<>0 or c.longitude<>0)
   and c.region_code is not null and split_part(c.region_code,'-',1)=k.code;
 if not found then return null; end if;

 pt:=extensions.st_setsrid(extensions.st_makepoint(v.longitude::float8,v.latitude::float8),4326);
 -- The existing lookup chooses the first intersecting polygon. Never treat
 -- a missing or overlapping polygon as a successful single-point recheck.
 select count(*) into hits from public.geo_boundaries g
  where g.boundary_kind='admin1' and extensions.st_intersects(g.geom,pt);
 if hits<>1 then return null; end if;
 select p.boundary_id,p.polygon_country,p.region_code,g.xmin::text as boundary_version,
   g.source,g.source_version,g.source_sha256
 into b from public.city_region_polygon_lookup(v.code,pt) p
 join public.geo_boundaries g on g.id=p.boundary_id;
 if not found then return null; end if;
 -- Exact same country and linked subdivision (or its established root).
 -- Country-equivalence and name/proximity waivers used by the daily scanner
 -- are intentionally insufficient for this targeted path.
 if b.polygon_country is distinct from v.code or b.region_code is null
   or (b.region_code<>v.region_code and b.region_code<>
       coalesce(public.geo_subdivision_root(v.region_code),v.region_code)) then
  return null;
 end if;

 -- Match the daily scanner's city-only evidence fingerprint exactly.
 proof:=md5(concat_ws('|',v.city_id,v.code,v.region_code,v.latitude,v.longitude,
    b.region_code,b.polygon_country));
 if proof is not distinct from v.details->>'evidence' then return null; end if;
 return jsonb_build_object(
   'token',md5(jsonb_build_object('review_id',v.id,'review_version',v.review_version,
     'details',v.details,'city_id',v.city_id,'city_version',v.city_version,
     'updated_at',v.updated_at,'current_evidence',proof,'boundary_id',b.boundary_id,
     'boundary_version',b.boundary_version,'source',b.source,
     'source_version',b.source_version,'source_sha256',b.source_sha256)::text),
   'previous_evidence',v.details->>'evidence','current_evidence',proof,
   'boundary_id',b.boundary_id,'source',b.source,'source_version',b.source_version
 );
end;
$fn$;
revoke all on function api_private.city_boundary_recheck_snapshot(uuid)
 from public,anon,authenticated,service_role;

-- The preview gives only an opaque snapshot token. No new coordinate,
-- source payload, geometry, or protected-record fields leave the database.
create or replace function api_private.preview_city_boundary_recheck(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v jsonb;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501';
 end if;
 v:=api_private.city_boundary_recheck_snapshot(p_review_id);
 return case when v is not null then jsonb_build_object('token',v->>'token') else null end;
end;
$fn$;
revoke all on function api_private.preview_city_boundary_recheck(uuid) from public,anon,authenticated,service_role;
create or replace function public.preview_city_boundary_recheck(p_review_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select api_private.preview_city_boundary_recheck(p_review_id)
$fn$;
revoke all on function public.preview_city_boundary_recheck(uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_city_boundary_recheck(uuid) to authenticated;

create or replace function api_private.recheck_corrected_city_boundary(
 p_review_id uuid,p_expected_evidence text,p_token text
)
returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare city_id uuid; v jsonb; affected int;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501';
 end if;
 if p_expected_evidence is null or p_token is null or
    p_expected_evidence !~ '^[0-9a-f]{32}$' or p_token !~ '^[0-9a-f]{32}$' then
  return jsonb_build_object('ok',false,'error','Refresh the boundary recheck preview.');
 end if;

 -- Lock the one exact pending source finding and its city, never another
 -- entity. Protect the reference geometry/maps from concurrent replacement
 -- during this short decision; NOWAIT makes a concurrent import retryable.
 select q.entity_id into city_id from public.review_queue q
  where q.id=p_review_id and q.entity_type='city' and q.review_type='city_link_conflict'
    and q.status='pending' and q.details->'restricted'='false'::jsonb
    and q.details->>'reason' in ('city region boundary','city country boundary')
    and not (q.details ?| array['member_ids','member_count','mapping_source','auto_closed'])
    and q.details->>'evidence'=p_expected_evidence
  for update nowait;
 if not found then return jsonb_build_object('ok',false,'error','The finding changed or is no longer open.'); end if;
 perform c.id from public.cities c join public.countries k on k.id=c.country_id
  where c.id=city_id for share of c,k nowait;
 if not found then return jsonb_build_object('ok',false,'error','The city is unavailable.'); end if;
 lock table public.geo_boundaries,public.geo_boundary_region_map,public.geo_subdivisions in share mode nowait;

 v:=api_private.city_boundary_recheck_snapshot(p_review_id);
 if v is null or v->>'token' is distinct from p_token or
    v->>'previous_evidence' is distinct from p_expected_evidence then
  return jsonb_build_object('ok',false,'error','The city or boundary evidence changed. Keep this finding open and refresh.');
 end if;

 -- Same evidence_changed semantics as the daily scanner. Only retire this
 -- old detector snapshot; retain original evidence and an exact audit receipt.
 update public.review_queue q set status='resolved',resolved_by=auth.uid(),resolved_at=now(),
  details=q.details||jsonb_build_object('auto_closed','evidence_changed',
   'targeted_recheck',jsonb_build_object('version','city_boundary_v1',
    'previous_evidence',p_expected_evidence,'current_evidence',v->>'current_evidence',
    'boundary_id',v->'boundary_id','source',v->>'source','source_version',v->>'source_version'))
  where q.id=p_review_id and q.entity_id=city_id and q.status='pending'
    and q.details->>'evidence'=p_expected_evidence;
 get diagnostics affected=row_count;
 if affected<>1 then raise exception 'The finding changed before saving'; end if;
 return jsonb_build_object('ok',true);
exception when lock_not_available then
 return jsonb_build_object('ok',false,'error','The city or reference boundaries are being updated. Refresh and retry.');
end;
$fn$;
revoke all on function api_private.recheck_corrected_city_boundary(uuid,text,text)
 from public,anon,authenticated,service_role;
create or replace function public.recheck_corrected_city_boundary(p_review_id uuid,p_expected_evidence text,p_token text)
returns jsonb language sql volatile security definer set search_path='' as $fn$
 select api_private.recheck_corrected_city_boundary(p_review_id,p_expected_evidence,p_token)
$fn$;
revoke all on function public.recheck_corrected_city_boundary(uuid,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.recheck_corrected_city_boundary(uuid,text,text) to authenticated;
