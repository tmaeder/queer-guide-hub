-- Lila's Craft source publishes an exact per-programme native entry ID and URL.
-- Existing editorial children can carry 'Rote Fabrik – Stage: …' with a venue
-- link while the same publisher calls the stage only 'Stage: …'. The generic
-- resolver deliberately regards the differing venue identity as reviewable;
-- it must not fall through to INSERT a second exact occurrence. No backfill.
create or replace function api_private.lila_programme_occurrence_hold(p_staging_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s public.ingestion_staging; raw jsonb; norm jsonb; edition uuid; festival uuid;
 source_key text; official_url text; event_title text; stage_name text; starts timestamptz; ends timestamptz;
 candidate_ids uuid[];
begin
 select * into s from public.ingestion_staging where id=p_staging_id;
 if not found or s.source_name is distinct from 'festival-programme' or s.target_table is distinct from 'events'
   or s.disposition not in('pending','approved') then return null; end if;
 raw:=s.raw_data;norm:=s.normalized_data;
 if coalesce(raw#>>'{scan,website}','') not in('https://lilaqueerfestival.ch/','https://lilaqueerfestival.ch')
   or raw->>'method' is distinct from 'structured' or norm#>>'{metadata,source}' is distinct from 'festival-programme'
   or norm#>>'{metadata,extraction_method}' is distinct from 'structured'
   or norm#>'{metadata,edition_candidate}' is distinct from 'false'::jsonb then return null;end if;
 if coalesce(raw#>>'{scan,edition_id}','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 or coalesce(raw#>>'{scan,festival_id}','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null;end if;
 edition:=(raw#>>'{scan,edition_id}')::uuid;festival:=(raw#>>'{scan,festival_id}')::uuid;
 source_key:=raw#>>'{event,sourceKey}';official_url:=raw#>>'{event,url}';event_title:=raw#>>'{event,title}';stage_name:=raw#>>'{event,venueName}';
 if coalesce(source_key,'') !~ '^[0-9]+$' or s.source_entity_id is distinct from edition::text||'|native|'||source_key
   or norm->>'parent_event_id' is distinct from edition::text or norm#>>'{metadata,edition_id}' is distinct from edition::text
   or norm#>>'{metadata,festival_id}' is distinct from festival::text
   or coalesce(official_url,'') !~ '^https://lilaqueerfestival\.ch/programm/[a-zA-Z0-9_-]+/?$'
   or norm->>'website' is distinct from official_url or norm#>>'{metadata,url}' is distinct from official_url
   or nullif(btrim(event_title),'') is null or norm->>'title' is distinct from event_title
   or coalesce(stage_name,'') !~ '^Stage: .+$' or norm->>'venue_name' is distinct from stage_name
   or norm#>>'{location,city}' is distinct from raw#>>'{scan,city}'
   or norm#>>'{location,country}' is distinct from raw#>>'{scan,country}'
   or raw#>>'{scan,country}' is distinct from 'CH' then return null;end if;
 if coalesce(raw#>>'{event,start}','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$'
   or coalesce(raw#>>'{event,end}','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' then return null;end if;
 begin starts:=(raw#>>'{event,start}')::timestamptz;ends:=(raw#>>'{event,end}')::timestamptz;
   if starts>=ends or (norm->>'start_date')::timestamptz is distinct from starts
     or (norm->>'end_date')::timestamptz is distinct from ends then return null;end if;
 exception when invalid_datetime_format or datetime_field_overflow then return null;end;
 -- An established exact native receipt already takes the normal update path;
 -- never suppress a changed capture there. No reassignment/merge in this guard.
 if exists(select 1 from public.event_sources x where x.source_slug='festival-programme' and x.source_entity_id=s.source_entity_id) then return null;end if;
 select array_agg(e.id order by e.id) into candidate_ids from public.events p
 join public.festivals f on f.id=p.festival_id
 join public.events e on e.parent_event_id=p.id
 join public.venues v on v.id=e.venue_id
 where p.id=edition and p.festival_id=festival and p.duplicate_of_id is null and p.is_public and not p.safety_gated
   and p.review_status='approved' and p.country='CH' and p.city_id is not null and p.country_id is not null
   and public.normalize_name(p.city)=public.normalize_name(raw#>>'{scan,city}')
   and f.merged_into_id is null and f.website in('https://lilaqueerfestival.ch/','https://lilaqueerfestival.ch')
   and e.duplicate_of_id is null and e.is_public and not e.safety_gated and e.review_status='approved'
   and e.status in('active','completed') and e.city_id=p.city_id and e.country_id=p.country_id
   and e.title=event_title and e.website=official_url and e.start_date=starts and e.end_date=ends
   -- Same publisher occurrence with a changed stage is also a reviewable
   -- identity conflict, not permission to create another child. A distinct
   -- URL/clock stays outside this predicate. Exact linked venue assignments
   -- remain eligible for normal resolution.
   and e.venue_name ~ '^Rote Fabrik – Stage: .+$'
   and (nullif(norm->>'venue_id','') is null or norm->>'venue_id' is distinct from e.venue_id::text)
   and v.name='Rote Fabrik' and v.duplicate_of_id is null and v.city_id=e.city_id and v.country_id=e.country_id
   and v.review_status='approved' and v.seo_indexable and not v.safety_gated and not v.gated_location_private;
 if coalesce(cardinality(candidate_ids),0)=0 then return null;end if;
 return jsonb_build_object('reason','lila_programme_occurrence_requires_identity_review','candidate_ids',candidate_ids,
  'source_entity_id',s.source_entity_id,'website',official_url,'edition_id',edition,
  'fingerprint',md5(concat_ws('|',s.source_entity_id,raw::text,norm::text,candidate_ids::text)));
end;
$fn$;
revoke all on function api_private.lila_programme_occurrence_hold(uuid) from public,anon,authenticated;
grant execute on function api_private.lila_programme_occurrence_hold(uuid) to service_role;

-- Explicit human approval remains historical fact. A hold is still recorded,
-- and selects that exact input fingerprint out of repeated auto-commit attempts.
create or replace function api_private.lila_programme_occurrence_held_and_logged(p_staging_id uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from public.ingestion_events i
  cross join lateral (select api_private.lila_programme_occurrence_hold(p_staging_id) as h) x
  where i.staging_id=p_staging_id and i.stage='commit' and i.new_status='deferred'
   and i.payload->>'reason'='lila_programme_occurrence_requires_identity_review'
   and i.payload->>'fingerprint'=x.h->>'fingerprint');
$fn$;
revoke all on function api_private.lila_programme_occurrence_held_and_logged(uuid) from public,anon,authenticated;
grant execute on function api_private.lila_programme_occurrence_held_and_logged(uuid) to service_role;

do $patch$
declare d text;d_code text;a text;b text;masked text;anchor_pos integer;
begin
 select pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure),regexp_replace(pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$  v_result_id   UUID;$a$;b:=a||$b$
  v_lila_hold jsonb;$b$;
 d_code:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Event commit occurrence declaration anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
   anchor_pos:=strpos(masked,a);
   if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Lila anchor cannot be mapped to original definition';end if;
   d:=overlay(d placing b from anchor_pos for length(a));
 end if;
 a:=$a$  IF v_existing_id IS NULL THEN
    INSERT INTO public.events ($a$;
 b:=$b$  -- Avoid a second exact Lila occurrence when the generic stage/venue matcher
  -- could not establish identity. Existing explicit source bindings still use
  -- the normal update path. No canonical event/source/parent mutation here.
  IF v_existing_id IS NULL THEN
    v_lila_hold:=api_private.lila_programme_occurrence_hold(v_stage.id);
    IF v_lila_hold IS NOT NULL THEN
      IF v_stage.reviewed_by IS NULL AND (v_stage.review_status IS DISTINCT FROM 'pending_review' OR v_stage.disposition IS DISTINCT FROM 'pending') THEN
        UPDATE public.ingestion_staging SET review_status='pending_review',disposition='pending',updated_at=now() WHERE id=v_stage.id;
      END IF;
      IF NOT api_private.lila_programme_occurrence_held_and_logged(v_stage.id) THEN
        INSERT INTO public.ingestion_events(staging_id,stage,new_status,actor,payload)
        VALUES(v_stage.id,'commit','deferred',p_actor,v_lila_hold||jsonb_build_object('prior_review_status',v_stage.review_status,'prior_disposition',v_stage.disposition,'reviewed_by',v_stage.reviewed_by));
      END IF;
      event_id:=NULL;action:='deferred';RETURN NEXT;RETURN;
    END IF;
  END IF;
  IF v_existing_id IS NULL THEN
    INSERT INTO public.events ($b$;
 d_code:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Event commit occurrence insert anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
   anchor_pos:=strpos(masked,a);
   if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Lila anchor cannot be mapped to original definition';end if;
   d:=overlay(d placing b from anchor_pos for length(a));
   execute d;
 end if;
 -- Machine holds surface in the native pending-review inbox. Human decisions are
 -- not reset; repeated automated commit does not claim the same audited hold.
 select pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure),regexp_replace(pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$      AND disposition IN ('pending','approved')$a$;
 b:=a||$b$
      AND NOT (source_name='festival-programme' AND reviewed_by IS NOT NULL AND api_private.lila_programme_occurrence_held_and_logged(id))$b$;
 d_code:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Event batch occurrence hold anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
   anchor_pos:=strpos(masked,a);
   if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Lila anchor cannot be mapped to original definition';end if;
   d:=overlay(d placing b from anchor_pos for length(a));
   execute d;
 end if;
 select pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ if q='staging' then$a$;
 b:=a||$b$
 if (s->>'source_name')='festival-programme' and api_private.lila_programme_occurrence_hold((s->>'id')::uuid) is not null then
  return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
    'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(c.fingerprint),
    'blocker','lila_programme_occurrence_requires_identity_review');
 end if;$b$;
 d_code:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'JEV occurrence hold anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
   anchor_pos:=strpos(masked,a);
   if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Lila anchor cannot be mapped to original definition';end if;
   d:=overlay(d placing b from anchor_pos for length(a));
   execute d;
 end if;
 select pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$and (s.source_name is distinct from 'festival-programme'$a$;
 b:=$b$and (s.source_name is distinct from 'festival-programme' or api_private.lila_programme_occurrence_hold(s.id) is null)
    and (s.source_name is distinct from 'festival-programme'$b$;
 d_code:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Autonomy occurrence hold anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
   anchor_pos:=strpos(masked,a);
   if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Lila anchor cannot be mapped to original definition';end if;
   d:=overlay(d placing b from anchor_pos for length(a));
   execute d;
 end if;
 select pg_get_functiondef('api_private.review_job_reason_needs_input(text,integer,text)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.review_job_reason_needs_input(text,integer,text)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$'city_lifecycle_requires_human_review'::text$a$;
 b:=a||$b$, 'lila_programme_occurrence_requires_identity_review'::text$b$;
 d_code:=regexp_replace(d,'--[^'||chr(10)||']*','','g');
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'JEV blocked-reason occurrence hold anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
   anchor_pos:=strpos(masked,a);
   if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Lila anchor cannot be mapped to original definition';end if;
   d:=overlay(d placing b from anchor_pos for length(a));
   execute d;
 end if;
end $patch$;
