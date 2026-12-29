-- New real GayCities browser receipts must carry typed source-date evidence.
-- No replay, backfill, role/policy changes, or changes to GayTravel4U's
-- historical source-name alias. Existing bound/merged events are held.
create or replace function api_private.gaycities_bound_provenance(
 p_raw text,p_bound jsonb,p_zone text,p_legacy_precision text,p_source text,p_source_id text,p_archive jsonb
) returns jsonb language plpgsql stable set search_path='' as $fn$
declare
 raw text:=btrim(p_raw); kind text; precision text; stamp text; local_day text;
 wall timestamp; wall_string text; instant timestamptz; source_offset text; parts text[];
 candidate_count integer; source_date date;
begin
 if raw is null or jsonb_typeof(p_bound) is distinct from 'object'
  or p_bound->>'raw' is distinct from raw or p_legacy_precision='unknown' then
   raise exception 'gaycities_bound_evidence_missing' using errcode='23514'; end if;
 kind:=p_bound->>'kind'; precision:=p_bound->>'precision'; stamp:=p_bound->>'iso';
 if stamp is null or stamp !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$'
   or not pg_input_is_valid(stamp,'timestamp with time zone') then
   raise exception 'gaycities_bound_utc_invalid' using errcode='23514'; end if;
 if kind='day' then
   if precision is distinct from 'day' or p_legacy_precision='minute'
    or not(raw~'^\d{4}-\d{2}-\d{2}$' or (p_legacy_precision='day' and raw~'^\d{4}-\d{2}-\d{2}T00:00:00$'))
    or not pg_input_is_valid(left(raw,10),'date') then
     raise exception 'gaycities_calendar_evidence_invalid' using errcode='23514'; end if;
   source_date:=left(raw,10)::date;
   if stamp is distinct from to_char(source_date,'YYYY-MM-DD')||'T00:00:00.000Z'
    or p_bound->>'local_day' is distinct from to_char(source_date,'YYYY-MM-DD')
    or p_bound->>'wall' is not null then
     raise exception 'gaycities_calendar_shifted' using errcode='23514'; end if;
 else
   if precision is distinct from 'minute' or p_legacy_precision='day' or p_zone is null
     or not (p_zone='UTC' or p_zone like '%/%')
     or not exists(select 1 from pg_timezone_names z where z.name=p_zone) then
     raise exception 'gaycities_named_zone_or_clock_missing' using errcode='23514'; end if;
   if kind='legacy-double-clock' then
     parts:=regexp_match(raw,'^(\d{4}-\d{2}-\d{2}) 00:00:00T(\d{2}:\d{2}:\d{2})$');
     if parts is not null then wall_string:=parts[1]||'T'||parts[2]; end if;
   elsif kind in('local-clock','offset-clock') then
     parts:=regexp_match(raw,'^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$');
     if parts is not null then
      wall_string:=parts[1]||'T'||parts[2]||':'||parts[3]||':'||coalesce(parts[4],'00');
      source_offset:=parts[5];
     end if;
   end if;
   if wall_string is null or not pg_input_is_valid(wall_string,'timestamp without time zone') then
     raise exception 'gaycities_source_clock_invalid' using errcode='23514'; end if;
   wall:=wall_string::timestamp;
   if to_char(wall,'YYYY-MM-DD"T"HH24:MI:SS') is distinct from wall_string then
     raise exception 'gaycities_source_clock_normalized' using errcode='23514'; end if;
   if kind='local-clock' and p_legacy_precision is null and wall::time='00:00:00' then
     raise exception 'gaycities_naive_midnight_ambiguous' using errcode='23514'; end if;
   if kind='offset-clock' then
     if source_offset is null or source_offset='-00:00'
      or not pg_input_is_valid(wall_string||source_offset,'timestamp with time zone') then
      raise exception 'gaycities_source_offset_invalid' using errcode='23514'; end if;
     instant:=(wall_string||source_offset)::timestamptz;
     if source_offset<>'Z' and instant at time zone p_zone<>wall then
       raise exception 'gaycities_offset_zone_conflict' using errcode='23514'; end if;
   else
     if source_offset is not null or kind not in('local-clock','legacy-double-clock') then
       raise exception 'gaycities_clock_kind_conflict' using errcode='23514'; end if;
     -- Recompute wall-clock candidates independently of the scraper. Reject
     -- gaps and folds instead of PostgreSQL's implicit DST choice.
     select count(distinct x.candidate),min(x.candidate) into candidate_count,instant
     from (
       select (wall-((t.sample at time zone p_zone)-(t.sample at time zone 'UTC'))) at time zone 'UTC' candidate
       from generate_series(-48,48,6) h(hours)
       cross join lateral (select (wall at time zone 'UTC')+make_interval(hours=>h.hours) sample) t
     ) x where x.candidate at time zone p_zone=wall;
     if candidate_count<>1 then raise exception 'gaycities_wall_clock_ambiguous_or_missing' using errcode='23514'; end if;
   end if;
   local_day:=to_char(instant at time zone p_zone,'YYYY-MM-DD');
   if stamp::timestamptz is distinct from instant
    or p_bound->>'wall' is distinct from to_char(instant at time zone p_zone,'YYYY-MM-DD"T"HH24:MI:SS')
    or p_bound->>'local_day' is distinct from local_day then
     raise exception 'gaycities_bound_clock_mismatch' using errcode='23514'; end if;
 end if;
 return jsonb_strip_nulls(jsonb_build_object(
  'source',p_source,'source_url',p_source,'source_id',p_source_id,
  'precision',precision,'time_status',case when precision='day' then 'pending' else 'confirmed' end,
  'value',stamp,'source_bound',raw,'source_kind',kind,'source_local_day',p_bound->>'local_day',
  'source_wall',p_bound->>'wall','timezone',p_zone,'contract','gaycities-bound-time:v1',
  'archive_capture',p_archive));
end;
$fn$;
revoke all on function api_private.gaycities_bound_provenance(text,jsonb,text,text,text,text,jsonb) from public,anon,authenticated,service_role;
-- commit_event_staging_item is SECURITY INVOKER and service-role only.
grant execute on function api_private.gaycities_bound_provenance(text,jsonb,text,text,text,text,jsonb) to service_role;

create or replace function api_private.gaycities_event_time_evidence(p_source_id text,p_raw jsonb,p_norm jsonb)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare
 evidence jsonb:=p_norm#>'{metadata,gaycities_time_contract}';
 source text:=p_raw->>'url'; host text; zone text; geo jsonb; archive jsonb;
 raw_city text:=nullif(btrim(p_raw#>>'{jsonLd,location,address,addressLocality}'),'');
 raw_country text:=nullif(btrim(p_raw#>>'{jsonLd,location,address,addressCountry}'),'');
 norm_city text:=p_norm#>>'{location,city}'; norm_country text:=p_norm#>>'{location,country}';
 legacy boolean:=coalesce(p_raw#>>'{jsonLd,_legacyTemplate}'='true',false);
 first jsonb; last jsonb;
begin
 if p_source_id is null or p_source_id !~ '^\d+$' or source is null
   or source !~ ('^https?://([a-z0-9-]+\.)?gaycities\.com/events/'||p_source_id||'([/-][^?#[:space:]]*)?$')
   or evidence->>'version' is distinct from 'gaycities-bound-time:v1'
   or evidence->>'source_id' is distinct from p_source_id
   or evidence->>'source_url' is distinct from source
   or p_norm#>>'{metadata,source_url}' is distinct from source
   or p_norm#>>'{metadata,url}' is distinct from source then
   raise exception 'gaycities_typed_source_evidence_required' using errcode='23514'; end if;
 host:=substring(source from '^https?://([^/]+)/');
 zone:=evidence->>'timezone'; geo:=evidence->'geo'; archive:=evidence->'archive';
 if zone is distinct from p_norm->>'timezone' or norm_city is null or norm_country is null
  or (zone is not null and (not(zone='UTC' or zone like '%/%') or not exists(select 1 from pg_timezone_names where name=zone))) then
   raise exception 'gaycities_source_geography_missing' using errcode='23514'; end if;
 if p_raw->>'fromWayback'='true' then
   if jsonb_typeof(archive) is distinct from 'object' or archive is distinct from p_raw->'archiveCapture'
    or archive->>'timestamp' is null or archive->>'timestamp' !~ '^\d{14}$'
    or archive->>'html_sha256' is null or archive->>'html_sha256' !~ '^[a-f0-9]{64}$'
    or archive->>'source_url' is distinct from source or archive->>'url' is null
    or not (starts_with(archive->>'url','https://web.archive.org/web/'||(archive->>'timestamp')||'id_/'||source)
            or starts_with(archive->>'url','https://web.archive.org/web/'||(archive->>'timestamp')||'/'||source)) then
     raise exception 'gaycities_archive_evidence_missing' using errcode='23514'; end if;
   -- A URL prefixed by the right ID but redirecting to another path is not proof.
   if split_part(split_part(regexp_replace(archive->>'url','^https://web\.archive\.org/web/\d{14}(id_)?/',''), '?',1),'#',1) is distinct from source then
     raise exception 'gaycities_archive_identity_conflict' using errcode='23514'; end if;
 elsif p_raw->>'fromWayback' is distinct from 'false' or (archive is not null and archive<>'null'::jsonb) then
   raise exception 'gaycities_archive_status_conflict' using errcode='23514'; end if;
 if geo is not null and geo<>'null'::jsonb then
   if jsonb_typeof(geo) is distinct from 'object' or geo->>'metro_id' is null
    or geo->>'metro_id' is distinct from p_norm#>>'{metadata,gaycities_metro_id}'
    or geo->>'city' is distinct from norm_city or geo->>'country' is distinct from norm_country
    or (raw_city is not null and lower(btrim(raw_city)) is distinct from lower(btrim(norm_city)))
    or (raw_country is not null and not coalesce(lower(btrim(raw_country))=lower(btrim(geo->>'country_name'))
          or (not legacy and upper(btrim(raw_country))=norm_country),false))
    or not coalesce(
       (geo->>'subdomain'=p_raw->>'subdomain' and host=(geo->>'subdomain')||'.gaycities.com')
       or (host in('www.gaycities.com','gaycities.com') and nullif(p_raw->>'subdomain','') is null
           and nullif(btrim(raw_city),'') is not null and nullif(btrim(raw_country),'') is not null),false)
    then raise exception 'gaycities_source_geography_conflict' using errcode='23514'; end if;
 else
   if zone is not null or lower(btrim(raw_city)) is distinct from lower(btrim(norm_city))
     or nullif(btrim(raw_country),'') is null then raise exception 'gaycities_direct_geo_required' using errcode='23514'; end if;
 end if;
 if legacy and p_raw#>>'{jsonLd,_legacyDatePrecision,start}' not in('day','minute') then
   raise exception 'gaycities_legacy_precision_required' using errcode='23514'; end if;
 if legacy and p_raw#>>'{jsonLd,_legacyDatePrecision,start}' is null then
   raise exception 'gaycities_legacy_precision_required' using errcode='23514'; end if;
 first:=api_private.gaycities_bound_provenance(p_raw#>>'{jsonLd,startDate}',evidence->'start',zone,
   case when legacy then p_raw#>>'{jsonLd,_legacyDatePrecision,start}' end,source,p_source_id,archive);
 if first->>'value' is distinct from p_norm->>'start_date' then
   raise exception 'gaycities_normalized_start_mismatch' using errcode='23514'; end if;
 if nullif(p_raw#>>'{jsonLd,endDate}','') is not null then
   if legacy and coalesce(p_raw#>>'{jsonLd,_legacyDatePrecision,end}','') not in('day','minute') then
     raise exception 'gaycities_legacy_end_precision_required' using errcode='23514'; end if;
   last:=api_private.gaycities_bound_provenance(p_raw#>>'{jsonLd,endDate}',evidence->'end',zone,
     case when legacy then p_raw#>>'{jsonLd,_legacyDatePrecision,end}' end,source,p_source_id,archive);
   if last->>'value' is distinct from p_norm->>'end_date' then
     raise exception 'gaycities_normalized_end_mismatch' using errcode='23514'; end if;
   if (first->>'precision'='minute' and last->>'precision'='minute'
       and (last->>'value')::timestamptz <= (first->>'value')::timestamptz)
     or ((first->>'precision'='day' or last->>'precision'='day')
       and last->>'source_local_day'<first->>'source_local_day') then
     raise exception 'gaycities_bounds_reversed' using errcode='23514'; end if;
 elsif p_norm->>'end_date' is not null or (evidence->'end' is not null and evidence->'end'<>'null'::jsonb) then
   raise exception 'gaycities_end_fabricated' using errcode='23514'; end if;
 return jsonb_strip_nulls(jsonb_build_object('start_date',first,'end_date',last));
end;
$fn$;
revoke all on function api_private.gaycities_event_time_evidence(text,jsonb,jsonb) from public,anon,authenticated,service_role;
-- commit_event_staging_item is SECURITY INVOKER and service-role only.
grant execute on function api_private.gaycities_event_time_evidence(text,jsonb,jsonb) to service_role;

-- Canonical geo may not be inferred from a source host or guess alone.
create or replace function api_private.gaycities_canonical_geo_matches(
 p_raw jsonb,p_norm jsonb,p_city uuid,p_country uuid,p_zone text
) returns boolean language sql stable set search_path='' as $fn$
 select exists(select 1 from public.cities c join public.countries co on co.id=c.country_id
  where c.id=p_city and c.country_id=p_country and c.duplicate_of_id is null and c.shell_status='real'
  and co.duplicate_of_id is null
  and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
  and lower(btrim(c.name))=lower(btrim(p_norm#>>'{location,city}'))
  and co.code=p_norm#>>'{location,country}'
  and (p_zone is null or c.timezone=p_zone)
  and (nullif(btrim(p_raw#>>'{jsonLd,location,address,addressCountry}'),'') is null
    or lower(btrim(p_raw#>>'{jsonLd,location,address,addressCountry}'))=lower(btrim(co.name))
    or (p_raw#>>'{jsonLd,_legacyTemplate}' is distinct from 'true'
        and upper(btrim(p_raw#>>'{jsonLd,location,address,addressCountry}'))=co.code)));
$fn$;
revoke all on function api_private.gaycities_canonical_geo_matches(jsonb,jsonb,uuid,uuid,text) from public,anon,authenticated,service_role;
-- commit_event_staging_item is SECURITY INVOKER and service-role only.
grant execute on function api_private.gaycities_canonical_geo_matches(jsonb,jsonb,uuid,uuid,text) to service_role;

-- functiondef-assert-ok: the original definition stays raw for re-execution;
-- idempotency check uses the comment-stripped copy.
-- Patch the deployed composition only at individually unique anchors; refuse
-- an unexpected version. Source evidence is checked before timestamptz casts
-- and identity locking; existing canonical records are never retimed.
do $commit_patch$
declare
 d text:=pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 dc text:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 anchors text[]:=array[
 $a$  v_start       TIMESTAMPTZ;$a$,
 $a$  v_start       := nullif(coalesce(v_norm->>'start_date', v_norm->'dates'->>'start'),'')::timestamptz;$a$,
 $a$  v_payload := jsonb_build_object('raw', v_stage.raw_data, 'normalized', v_norm, 'enriched', v_enr);$a$,
 $a$  IF v_existing_id IS NULL THEN v_existing_id:=api_private.resolve_content_identity('event',$a$,
 $a$  -- Avoid a second exact Lila occurrence$a$,
 $a$      status, created_at, updated_at
    ) VALUES ($a$,
 $a$      'active', now(), now()
    ) RETURNING id INTO v_result_id;$a$
 ];
 anchor text;
begin
 if position('api_private.gaycities_event_time_evidence' in dc)>0 then return; end if;
 foreach anchor in array anchors loop
  if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then
   raise exception 'GayCities commit writer anchor changed'; end if;
 end loop;
 d:=replace(d,anchors[1],anchors[1]||E'\n  v_gc_provenance JSONB;\n  v_gc_source_bound BOOLEAN := false;');
 d:=replace(d,anchors[2],$p$  IF v_stage.source_name='gaycities' AND v_stage.source_entity_id ~ '^\d+$' THEN
    v_gc_provenance:=api_private.gaycities_event_time_evidence(v_stage.source_entity_id,v_stage.raw_data,v_norm);
  END IF;
$p$||anchors[2]);
 d:=replace(d,anchors[3],$p$  IF v_gc_provenance IS NOT NULL AND NOT api_private.gaycities_canonical_geo_matches(v_stage.raw_data,v_norm,v_city_id,v_country_id,v_timezone) THEN
    RAISE EXCEPTION 'gaycities_canonical_geography_conflict' USING ERRCODE='23514';
  END IF;
$p$||anchors[3]);
 d:=replace(d,anchors[4],$p$  IF v_gc_provenance IS NOT NULL THEN v_gc_source_bound:=v_existing_id IS NOT NULL; END IF;
$p$||anchors[4]);
 d:=replace(d,anchors[5],$p$  IF v_gc_provenance IS NOT NULL AND v_existing_id IS NOT NULL THEN
    -- Identity collisions and existing untyped dates belong in review, not
    -- a new canonical record or automatic backfill via ordinary ingestion.
    IF NOT v_gc_source_bound OR NOT EXISTS (
      SELECT 1 FROM public.events e WHERE e.id=v_existing_id
        AND e.duplicate_of_id IS NULL AND e.data_source='gaycities' AND e.external_id=v_source_eid
        AND e.start_date IS NOT DISTINCT FROM v_start AND e.end_date IS NOT DISTINCT FROM v_end
        AND e.timezone IS NOT DISTINCT FROM v_timezone AND e.city_id IS NOT DISTINCT FROM v_city_id
        AND e.country_id IS NOT DISTINCT FROM v_country_id
        AND e.field_provenance->'start_date'=v_gc_provenance->'start_date'
        AND e.field_provenance->'end_date' IS NOT DISTINCT FROM v_gc_provenance->'end_date'
    ) THEN
      RAISE EXCEPTION 'gaycities_existing_occurrence_requires_review' USING ERRCODE='23514';
    END IF;
  END IF;
$p$||anchors[5]);
 d:=replace(d,anchors[6],$p$      status, created_at, updated_at, field_provenance
    ) VALUES ($p$);
 d:=replace(d,anchors[7],$p$      'active', now(), now(), coalesce(v_gc_provenance,'{}'::jsonb)
    ) RETURNING id INTO v_result_id;$p$);
 execute d;
end;
$commit_patch$;

-- Existing scanners compare stored timestamps. Exempt only an exact, still
-- current, source-typed GayCities mixed-precision interval with correctly
-- ordered local calendar dates. Never exempt an untyped or human-edited row.
create or replace function api_private.gaycities_mixed_bounds_valid(
 p_source text,p_id text,p_start timestamptz,p_end timestamptz,p_zone text,p_provenance jsonb
) returns boolean language plpgsql stable set search_path='' as $fn$
declare a jsonb:=p_provenance->'start_date'; b jsonb:=p_provenance->'end_date';
begin
 if p_source is distinct from 'gaycities' or p_id is null or p_id !~ '^\d+$'
  or p_start is null or p_end is null
  or a->>'contract' is distinct from 'gaycities-bound-time:v1'
  or b->>'contract' is distinct from 'gaycities-bound-time:v1'
  or a->>'source_id' is distinct from p_id or b->>'source_id' is distinct from p_id
  or coalesce(a->>'precision','') not in('day','minute') or coalesce(b->>'precision','') not in('day','minute')
  or not (a->>'precision'='day' or b->>'precision'='day')
  or a->>'value' is distinct from to_char(p_start at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  or b->>'value' is distinct from to_char(p_end at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  or p_zone is null or not exists(select 1 from pg_timezone_names where name=p_zone)
  or a->>'timezone' is distinct from p_zone or b->>'timezone' is distinct from p_zone then
  return false; end if;
 return coalesce(
  a->>'source_local_day'=to_char(p_start at time zone case when a->>'precision'='day' then 'UTC' else p_zone end,'YYYY-MM-DD')
  and b->>'source_local_day'=to_char(p_end at time zone case when b->>'precision'='day' then 'UTC' else p_zone end,'YYYY-MM-DD')
  and a->>'source_local_day'<=b->>'source_local_day',false);
end;
$fn$;
revoke all on function api_private.gaycities_mixed_bounds_valid(text,text,timestamptz,timestamptz,text,jsonb) from public,anon,authenticated,service_role;

-- functiondef-assert-ok: preserve other quality and invariant predicates.
do $precision_scanners$
declare
 d text:=pg_get_functiondef('api_private.run_data_invariants(boolean)'::regprocedure);
 q text:=pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure);
 anchor text:='duplicate_of_id is null and end_date < start_date';
 quality_anchor text:='from e where end_date is not null and end_date < start_date';
 guard text:=' and not api_private.gaycities_mixed_bounds_valid(data_source,external_id,start_date,end_date,timezone,field_provenance)';
begin
 if position('api_private.gaycities_mixed_bounds_valid' in d)=0 then
   if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>2 then
     raise exception 'GayCities date invariant anchor changed'; end if;
   execute replace(d,anchor,anchor||guard);
 end if;
 if position('api_private.gaycities_mixed_bounds_valid' in q)=0 then
   if (length(q)-length(replace(q,quality_anchor,'')))/length(quality_anchor)<>1 then
     raise exception 'GayCities date quality anchor changed'; end if;
   execute replace(q,quality_anchor,quality_anchor||guard);
 end if;
end;
$precision_scanners$;

-- Human-readable review explanation; does not decide the staging case.
insert into public.pipeline_explanations(key,title,body,what_now,severity) values
('pipeline-validate:W_GAYCITIES_TIME_CONTRACT_REVIEW','GayCities event time needs source review',
 'The browser-source event has missing or inconsistent typed date or clock evidence. Its local time, exact offset or calendar-only date cannot be safely committed. No canonical event date has changed.',
 'Check the exact public GayCities receipt, local date and time, named timezone, and archive capture identity if historical. Do not approve an uncertain clock or replay an existing event. Correct the original source evidence or hold for review.','warning')
on conflict(key) do nothing;
