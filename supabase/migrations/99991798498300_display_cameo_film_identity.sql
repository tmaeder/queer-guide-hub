-- Exact public cinema ticket/film occurrence evidence is required before
-- this one source cohort may alter canonical events. No backfill or mutation
-- of existing captures/decisions on migration. Unknown/missing proof is held.
create or replace function api_private.display_cameo_film_identity_held(p_source text,p_raw jsonb,p_norm jsonb)
returns boolean language plpgsql stable set search_path='' as $fn$
declare proof jsonb:=p_raw->'cameo_programme'; row_evidence jsonb:=proof->'row'; ticket text:=btrim(p_raw->>'tickets');
 ticket_pattern text:='^https://www[.]advance-ticket[.]ch/omniticket/kinocameo/[0-9]+$'; starts timestamptz;
 title_key text:=regexp_replace(btrim(p_raw->>'title'),'[[:space:]]+',' ','g');
begin
 if p_source is distinct from 'display-magazin' then return false;end if;
 if not coalesce((p_raw->>'kultur_art'='kino' and p_raw#>>'{venue,venue}'='Kino Cameo' and
  p_raw#>>'{venue,city}'='Winterthur' and ticket~ticket_pattern)
  or (p_norm->>'event_type'='film' and p_norm->>'venue_name'='Kino Cameo' and
  p_norm#>>'{location,city}'='Winterthur' and btrim(p_norm->>'ticket_url')~ticket_pattern),false) then return false;end if;
 if p_raw->>'kultur_art' is distinct from 'kino' or p_raw#>>'{venue,venue}' is distinct from 'Kino Cameo'
  or p_raw#>>'{venue,city}' is distinct from 'Winterthur' or not coalesce(ticket~ticket_pattern,false)
  or p_norm->>'event_type' is distinct from 'film' or p_norm->>'venue_name' is distinct from 'Kino Cameo'
  or p_norm#>>'{location,city}' is distinct from 'Winterthur' or p_norm#>>'{location,timezone}' is distinct from 'Europe/Zurich'
  or p_norm->>'ticket_url' is distinct from ticket
  or (p_raw->>'id'='27017' and p_raw->>'title'='We Are All Strangers' and coalesce(p_raw->>'description','') ilike '%Andrew Haigh%')
  or proof is distinct from p_norm#>'{metadata,cameo_programme}'
  or proof->>'policy' is distinct from 'display_cameo_programme:v1'
  or proof->>'status' is distinct from 'verified'
  or proof->>'source_url' is distinct from 'https://kinocameo.ch/spielplan'
  or not coalesce((row_evidence->>'film_path')~'^/film/[a-z0-9-]+$',false)
  or row_evidence->>'ticket' is distinct from ticket or nullif(title_key,'') is null
  or regexp_replace(btrim(row_evidence->>'title'),'[[:space:]]+',' ','g') is distinct from title_key
  or regexp_replace(btrim(coalesce(p_norm->>'title',p_norm->>'name')),'[[:space:]]+',' ','g') is distinct from title_key
  or p_raw#>>'{source_session,venue}' is distinct from 'Kino Cameo'
  or p_raw#>>'{source_session,city}' is distinct from 'Winterthur'
  or p_raw#>>'{source_session,date}' is distinct from row_evidence->>'date'
  or p_raw#>>'{source_session,start}' is distinct from row_evidence->>'time'
  or p_raw->>'start_date' is distinct from (row_evidence->>'date')||' '||(row_evidence->>'time')||':00'
  or not coalesce((p_norm->>'start_date')~'(Z|[+-][0-9]{2}:[0-9]{2})$',false)
  or not coalesce((row_evidence->>'date')~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' and (row_evidence->>'time')~'^([01][0-9]|2[0-3]):[0-5][0-9]$',false)
 then return true;end if;
 begin starts:=(p_norm->>'start_date')::timestamptz;
 exception when invalid_datetime_format or datetime_field_overflow then return true;end;
 return to_char(starts at time zone 'Europe/Zurich','YYYY-MM-DD HH24:MI:SS.MS') is distinct from
  (row_evidence->>'date')||' '||(row_evidence->>'time')||':00.000';
end;$fn$;
revoke all on function api_private.display_cameo_film_identity_held(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.display_cameo_film_identity_held(text,jsonb,jsonb) to service_role;

create or replace function api_private.display_cameo_film_hold_logged(p_id uuid,p_raw jsonb,p_norm jsonb)
returns boolean language sql stable set search_path='' as $fn$
 select exists(select 1 from public.ingestion_events i where i.staging_id=p_id and i.stage='commit' and i.new_status='deferred'
 and i.payload->>'reason'='display_cameo_film_identity_requires_review'
 and i.payload->>'fingerprint'=md5(jsonb_build_array(p_raw,p_norm)::text));
$fn$;
revoke all on function api_private.display_cameo_film_hold_logged(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.display_cameo_film_hold_logged(uuid,jsonb,jsonb) to service_role;

do $patch$
declare d text;d_code text;a text;b text;masked text;anchor_pos integer;
begin
 select pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure),regexp_replace(pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);$a$;
 b:=$b$  IF api_private.display_cameo_film_identity_held(v_stage.source_name,v_stage.raw_data,v_stage.normalized_data) THEN
    IF v_stage.reviewed_by IS NULL AND (v_stage.review_status IS DISTINCT FROM 'pending_review' OR v_stage.disposition IS DISTINCT FROM 'pending') THEN
      UPDATE public.ingestion_staging SET review_status='pending_review',disposition='pending',updated_at=now() WHERE id=v_stage.id;
    END IF;
    IF NOT api_private.display_cameo_film_hold_logged(v_stage.id,v_stage.raw_data,v_stage.normalized_data) THEN
      INSERT INTO public.ingestion_events(staging_id,stage,new_status,actor,payload)
      VALUES(v_stage.id,'commit','deferred',p_actor,jsonb_build_object('reason','display_cameo_film_identity_requires_review',
       'fingerprint',md5(jsonb_build_array(v_stage.raw_data,v_stage.normalized_data)::text),'prior_review_status',v_stage.review_status,
       'prior_disposition',v_stage.disposition,'reviewed_by',v_stage.reviewed_by));
    END IF;
    event_id:=NULL;action:='deferred';RETURN NEXT;RETURN;
  END IF;
  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
  if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Cameo commit anchor changed';end if;
  select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
   into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
  anchor_pos:=strpos(masked,a);
  if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Cameo anchor cannot be mapped to original definition';end if;
  execute overlay(d placing b from anchor_pos for length(a));
 end if;
 -- A machine hold becomes pending_review. Preserve deliberate historical
 -- approval, but do not repeatedly claim the same immutable blocked snapshot.
 select pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure),regexp_replace(pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$      AND NOT api_private.bearadise_programme_membership_held(source_name,raw_data,normalized_data)$a$;
 b:=a||$b$
      AND NOT (source_name='display-magazin' AND reviewed_by IS NOT NULL
       AND api_private.display_cameo_film_identity_held(source_name,raw_data,normalized_data)
       AND api_private.display_cameo_film_hold_logged(id,raw_data,normalized_data))$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
  if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Cameo batch anchor changed';end if;
  select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
   into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
  anchor_pos:=strpos(masked,a);
  if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Cameo anchor cannot be mapped to original definition';end if;
  execute overlay(d placing b from anchor_pos for length(a));
 end if;
 select pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ if api_private.bearadise_programme_membership_held(s->>'source_name',s->'raw_data',s->'normalized_data') then$a$;
 b:=$b$ if api_private.display_cameo_film_identity_held(s->>'source_name',s->'raw_data',s->'normalized_data') then
  return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
   'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(c.fingerprint),
   'blocker','display_cameo_film_identity_requires_review');
 end if;
 $b$||a;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
  if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Cameo JEV anchor changed';end if;
  select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
   into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
  anchor_pos:=strpos(masked,a);
  if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Cameo anchor cannot be mapped to original definition';end if;
  execute overlay(d placing b from anchor_pos for length(a));
 end if;
 select pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$   and not api_private.bearadise_programme_membership_held(s.source_name,s.raw_data,s.normalized_data)$a$;
 b:=a||$b$
   and not api_private.display_cameo_film_identity_held(s.source_name,s.raw_data,s.normalized_data)$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
  if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Cameo autonomy anchor changed';end if;
  select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
   into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
  anchor_pos:=strpos(masked,a);
  if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Cameo anchor cannot be mapped to original definition';end if;
  execute overlay(d placing b from anchor_pos for length(a));
 end if;
 select pg_get_functiondef('api_private.review_job_reason_needs_input(text,integer,text)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.review_job_reason_needs_input(text,integer,text)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$'city_lifecycle_requires_human_review'::text$a$;
 b:=a||$b$, 'display_cameo_film_identity_requires_review'::text$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
  if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Cameo human reason anchor changed';end if;
  select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
   into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
  anchor_pos:=strpos(masked,a);
  if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable Cameo anchor cannot be mapped to original definition';end if;
  execute overlay(d placing b from anchor_pos for length(a));
 end if;
end $patch$;

-- Explain the review warning using the existing editor registry. Preserve a
-- previously edited explanation rather than overwrite staff-authored prose.
insert into public.pipeline_explanations(key,title,body,what_now,severity) values
('pipeline-validate:W_DISPLAY_CAMEO_FILM_IDENTITY_REVIEW','Cinema screening identity needs review',
 'The Display listing cannot be tied to one matching official Kino Cameo screening, or its captured synopsis contradicts the verified film identity. No canonical event or ticket has been changed by this hold.',
 'Compare the original receipt with the film title, local date and time, and exact ticket on the official cinema programme. Do not approve a contradictory or unverified capture. Correct the canonical record separately using confirmed sources if needed.','warning')
on conflict(key) do nothing;
