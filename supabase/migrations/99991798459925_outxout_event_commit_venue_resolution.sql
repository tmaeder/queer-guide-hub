-- The OutXOut wrapper was the only caller that resolved publisher venue IDs.
-- Restoring separate event occurrences directly through commit_event_staging_item
-- consequently inserted venue_id=NULL, despite the saved publisher identity.
-- Resolve at the shared commit boundary instead. Explicit staged venue choices
-- and existing canonical event records are not rewritten.
set local lock_timeout = '5s';

create or replace function api_private.resolve_outxout_event_venue(p_raw jsonb, p_normalized jsonb)
returns uuid language plpgsql set search_path = '' as $fn$
declare
  venue_slug text := nullif(p_normalized#>>'{metadata,source_venue_slug}','');
  publisher_native_id text := nullif(p_raw->>'venue_id','');
  source_country text := upper(nullif(p_normalized#>>'{location,country}',''));
  source_city text := public.city_canonical_key(p_normalized#>>'{location,city}');
  source_address text := nullif(btrim(p_normalized#>>'{location,address}'),'');
  street_key text;
  source_region text;
  mapping public.outxout_sync_entities%rowtype;
  target public.venues%rowtype;
  target_city public.cities%rowtype;
  target_country public.countries%rowtype;
  next_id uuid;
  seen uuid[] := '{}';
begin
  -- Do not guess a venue from title/name or a bare source slug.
  if venue_slug is null or venue_slug is distinct from p_raw->>'venue_slug'
     or publisher_native_id is null or publisher_native_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or source_country is null or source_country !~ '^[A-Z]{2}$'
     or nullif(source_city,'') is null or source_address is null
     or source_address is distinct from btrim(p_raw->>'event_address')
  then return null; end if;

  select * into mapping from public.outxout_sync_entities m
   where m.source_entity_id = 'venue/' || venue_slug and m.target_table = 'venues'
   for share;
  if not found or mapping.target_id is null
     or publisher_native_id is distinct from mapping.native_id
     or publisher_native_id is distinct from mapping.normalized#>>'{metadata,source_native_id}'
     or source_country is distinct from upper(mapping.normalized#>>'{location,country}')
     or source_city is distinct from public.city_canonical_key(mapping.normalized#>>'{location,city}')
     or source_address is distinct from btrim(mapping.normalized#>>'{location,address}')
     or exists (select 1 from public.outxout_sync_entities peer
       where peer.target_table = 'venues' and peer.native_id = publisher_native_id
         and peer.source_entity_id <> mapping.source_entity_id
         and peer.target_id is distinct from mapping.target_id)
  then return null; end if;

  -- Follow catalogue aliases without mutating the mapping (unmerge remains
  -- possible). Refuse missing, cyclic or unexpectedly long chains.
  next_id := mapping.target_id;
  for hop in 0..5 loop
    if next_id is null or next_id = any(seen) then return null; end if;
    seen := array_append(seen,next_id);
    select * into target from public.venues v where v.id = next_id for share;
    if not found or target.closed_at is not null
       or coalesce(target.closure_status,'open') <> 'open'
       or coalesce(target.safety_gated,false)
       or target.enrichment_status#>>'{nonvenue_candidate,status}' = 'confirmed'
    then return null; end if;
    exit when target.duplicate_of_id is null;
    next_id := target.duplicate_of_id;
  end loop;
  if target.duplicate_of_id is not null or target.closed_at is not null
     or coalesce(target.closure_status,'open') <> 'open'
     or target.review_status is distinct from 'approved'
     or target.seo_indexable is distinct from true
     or coalesce(target.safety_gated,false)
     or target.enrichment_status#>>'{nonvenue_candidate,status}' = 'confirmed'
  then return null; end if;

  -- Independent location corroboration: the exact publisher address must
  -- still contain a street number/name that matches the canonical venue.
  -- Canonical city aliases are allowed (e.g. New York City -> New York).
  select * into target_city from public.cities c
   where c.id=target.city_id and c.country_id=target.country_id and c.duplicate_of_id is null;
  if not found then return null; end if;
  select * into target_country from public.countries co
   where co.id=target.country_id and co.duplicate_of_id is null;
  if not found or upper(target_country.code) is distinct from source_country then return null; end if;

  if source_city is distinct from public.city_canonical_key(target_city.name)
     and not exists (select 1 from public.city_aliases a
       where a.city_id=target_city.id and a.alias_key=source_city)
  then return null; end if;
  if nullif(btrim(p_normalized#>>'{location,state}'),'') is not null then
    source_region := public.resolve_region_code(source_country,p_normalized#>>'{location,state}');
    if source_region is not null and source_region is distinct from target_city.region_code
    then return null; end if;
  end if;
  street_key := btrim(regexp_replace(lower(split_part(source_address,',',1)),'[^[:alnum:]]+',' ','g'));
  if length(street_key)<6 or street_key !~ '[0-9]'
     or target.address is null
     or position(' '||street_key||' ' in ' '||btrim(regexp_replace(lower(target.address),'[^[:alnum:]]+',' ','g'))||' ')=0
  then return null; end if;

  return target.id;
end;
$fn$;
revoke all on function api_private.resolve_outxout_event_venue(jsonb,jsonb) from public, anon, authenticated;
grant execute on function api_private.resolve_outxout_event_venue(jsonb,jsonb) to service_role;

-- functiondef-assert-ok: d stays raw because it is re-executed as the patched
-- function; the idempotency search runs on the comment-stripped copy dc.
do $commit_patch$
declare
  d text := pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
  dc text := regexp_replace(d, '--[^' || chr(10) || ']*', '', 'g');
  anchor text := E'  v_source_eid  := coalesce(v_stage.source_entity_id, v_meta->>''id'', v_meta->>''external_id'', v_meta->>''source_id'');\n';
begin
  if position('api_private.resolve_outxout_event_venue' in dc)>0 then return; end if;
  if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then
    raise exception 'Event staging commit source identity changed';
  end if;
  execute replace(d,anchor,anchor || $shared$

  -- Only supply a missing staging association. Existing explicit assignments,
  -- especially human decisions, are outside this inference path.
  IF v_source_slug = 'outxout' AND v_venue_id IS NULL THEN
    v_venue_id := api_private.resolve_outxout_event_venue(v_stage.raw_data,v_norm);
  END IF;
$shared$);
end;
$commit_patch$;

do $wrapper_patch$
declare
  d text := pg_get_functiondef('public.outxout_commit_batch(uuid,integer)'::regprocedure);
  legacy text := $old$    -- Identity links from this publisher are stronger than coincident name/geography.
    select target_id into oid from outxout_sync_entities where source_entity_id='venue/'||(n->'metadata'->>'source_venue_slug') and target_table='venues';
    for hop in 1..5 loop
     exit when oid is null or not exists(select 1 from venues where id=oid and duplicate_of_id is not null);
     select duplicate_of_id into oid from venues where id=oid;
    end loop;
    if oid is not null then
     update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{venue_id}',to_jsonb(oid::text)) where id=s.id;
    end if;
$old$;
begin
  if position('Venue mapping is resolved by commit_event_staging_item' in d)>0 then return; end if;
  if (length(d)-length(replace(d,legacy,'')))/length(legacy)<>1 then
    raise exception 'OutXOut wrapper venue resolution changed';
  end if;
  -- Do not prefill an unverified ID or override an explicit staging choice.
  -- The generic commit handles this equally for wrapper and restoration paths.
  execute replace(d,legacy,E'    -- Venue mapping is resolved by commit_event_staging_item.\n');
end;
$wrapper_patch$;
