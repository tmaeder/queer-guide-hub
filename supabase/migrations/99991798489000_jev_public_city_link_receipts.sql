-- General geography review must not send protected locations or grouped
-- mapping records to the external reviewer. Public, individual venue cases
-- can use an exact existing publisher receipt, for recheck evidence only.
create or replace function api_private.jev_public_city_link_blocked(p_case public.admin_review_cases,p_source jsonb,p_record jsonb)
returns boolean language sql stable set search_path='' as $fn$
 select coalesce(p_source->>'review_type','')<>'city_link_conflict'
   or p_source->>'status' is distinct from 'pending'
   or p_source#>'{details,restricted}' is distinct from 'false'::jsonb
   or p_case.item#>'{meta,details,restricted}' is distinct from 'false'::jsonb
   or p_case.item#>>'{meta,details,evidence}' is distinct from p_source#>>'{details,evidence}'
   or coalesce(p_case.item#>'{meta,details}','{}'::jsonb) ?| array['member_ids','member_count','mapping_source']
   or coalesce(p_source->'details','{}'::jsonb) ?| array['member_ids','member_count','mapping_source']
   or p_case.review_member_count is distinct from 1
   or p_source->>'entity_id' is distinct from p_case.item->>'entity_id'
   or p_record->>'id' is distinct from p_source->>'entity_id'
   or coalesce(p_record->'safety_gated'='true'::jsonb,false)
   or coalesce(p_record->'gated_location_private'='true'::jsonb,false)
   or coalesce(p_record->>'category'='cruising',false)
   or p_record->>'duplicate_of_id' is not null
   or (p_source->>'entity_type'='venue' and (
     p_record->'safety_gated' is distinct from 'false'::jsonb
     or p_record->'gated_location_private' is distinct from 'false'::jsonb
     or p_record->'seo_indexable' is distinct from 'true'::jsonb
     or p_record->>'review_status' is distinct from 'approved'));
$fn$;
revoke all on function api_private.jev_public_city_link_blocked(public.admin_review_cases,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function api_private.jev_public_city_link_receipt(p_review uuid,p_venue uuid,p_lock boolean default false)
returns jsonb language plpgsql set search_path='' as $fn$
declare q public.review_queue;v public.venues;c public.cities;r public.venue_sources;fingerprint text;result jsonb;
begin
 select * into q from public.review_queue where id=p_review and entity_id=p_venue and entity_type='venue'
   and review_type='city_link_conflict' and status='pending';
 if not found or q.details->'restricted' is distinct from 'false'::jsonb or q.details->'hard_blocker' is distinct from 'true'::jsonb
   or q.details ?| array['member_ids','member_count','mapping_source']
   or q.details->>'reason' not in('distant city','region conflict','non settlement') then return null;end if;
 select * into v from public.venues where id=p_venue and duplicate_of_id is null and review_status='approved'
   and seo_indexable and safety_gated=false and gated_location_private=false and category is distinct from 'cruising'
   and closed_at is null and closure_status='open';
 if not found then return null;end if;
 select * into c from public.cities where id=v.city_id;
 if not found or v.country_id is distinct from c.country_id then return null;end if;
 fingerprint:=md5(concat_ws('|',v.city_id,v.country_id,q.details->>'reason',v.state,v.city,c.region_code,
    q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated));
 if fingerprint is distinct from q.details->>'evidence' then return null;end if;
 -- Direct source FK and exact publisher identifier/URL/name, not a fuzzy venue
 -- lookup. Multiple different publisher identifiers or source locations abstain.
 select s.* into r from public.venue_sources s
 where s.venue_id=v.id and s.source_slug='spartacus'
  and s.source_entity_id ~ '^[0-9]+$' and s.source_url ~ '^https://spartacus[.]gayguide[.]travel/goingout/[^/?#[:space:]]+/[^/?#[:space:]]+/[0-9]+_[^/?#[:space:]]+/?$'
  and s.source_url !~* '%(2f|5c|2e|25)'
  and regexp_replace(s.source_url,'.*/([0-9]+)_[^/]+/?$','\1')=s.source_entity_id
  and s.payload_hash ~ '^[a-f0-9]{64}$' and s.last_seen_at is not null
  and lower(trim(s.payload#>>'{normalized,name}'))=lower(trim(v.name))
  and length(trim(v.name)) between 5 and 160
  and length(trim(s.payload#>>'{normalized,location,city}')) between 2 and 120
  and length(trim(s.payload#>>'{normalized,location,address}')) between 3 and 300
  and not exists(select 1 from public.venue_sources other where other.venue_id=v.id and other.source_slug='spartacus'
   and (other.source_entity_id is distinct from s.source_entity_id
     or lower(trim(other.payload#>>'{normalized,name}')) is distinct from lower(trim(s.payload#>>'{normalized,name}'))
     or lower(trim(other.payload#>>'{normalized,location,city}')) is distinct from lower(trim(s.payload#>>'{normalized,location,city}'))
     or lower(trim(other.payload#>>'{normalized,location,address}')) is distinct from lower(trim(s.payload#>>'{normalized,location,address}'))))
 order by s.is_primary desc,s.last_seen_at desc,s.id limit 1;
 if not found then return null;end if;
 if p_lock then
  perform 1 from public.venue_sources where id=r.id and payload_hash=r.payload_hash for share;
  if not found then return null;end if;
 end if;
 return jsonb_build_object('version',1,'venue_id',v.id,'review_id',q.id,'review_evidence',fingerprint,
   'record_updated_at',v.updated_at,'receipt_id',r.id,'payload_hash',r.payload_hash,'source_slug',r.source_slug,
   'source_entity_id',r.source_entity_id,'source_url',r.source_url,'name',v.name,
   'city',trim(r.payload#>>'{normalized,location,city}'),'address',trim(r.payload#>>'{normalized,location,address}'),
   'captured_at',r.last_seen_at);
end;
$fn$;
revoke all on function api_private.jev_public_city_link_receipt(uuid,uuid,boolean) from public,anon,authenticated,service_role;

-- Use the normal leased context and its existing apply-time fingerprint. The
-- protected early return precedes public projection and external retrieval.
do $patch$
declare s text:=pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure);a text;b text;
begin
 a:=$a$ e:=api_private.jev_record(entity_table,nullif(c.item->>'entity_id','')::uuid,p_lock);$a$;
 b:=a||$b$
 if q='general-review' and c.item#>>'{meta,review_type}'='city_link_conflict'
   and api_private.jev_public_city_link_blocked(c,s,e) is distinct from false then
   return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,
     'related','{}'::jsonb,'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,
     'input_hash',md5(c.fingerprint),'blocker','protected_review');
 end if;
$b$;
 if position('jev_public_city_link_blocked(c,s,e)' in s)=0 then
  if length(s)-length(replace(s,a,''))<>length(a) then raise exception 'JEV geo guard anchor changed';end if;
  s:=replace(s,a,b);
 end if;
 a:=$a$ select coalesce(jsonb_object_agg(key,case when key in('publisher_sources','category_source','translation_source') then value else api_private.jev_public_record(value) end),'{}') into rel from jsonb_each(rawrel);$a$;
 b:=$b$ if q='general-review' and c.item#>>'{meta,review_type}'='city_link_conflict' and entity_table='venues' then
  rawrel:=rawrel||jsonb_build_object('venue_location_receipt',api_private.jev_public_city_link_receipt((c.item->>'id')::uuid,(e->>'id')::uuid,p_lock));
 end if;
 select coalesce(jsonb_object_agg(key,case when key in('publisher_sources','category_source','translation_source','venue_location_receipt') then value else api_private.jev_public_record(value) end),'{}') into rel from jsonb_each(rawrel);$b$;
 if position('jev_public_city_link_receipt((c.item' in s)=0 then
  if length(s)-length(replace(s,a,''))<>length(a) then raise exception 'JEV geo receipt anchor changed';end if;
  s:=replace(s,a,b);
 end if;
 execute s;
end $patch$;
