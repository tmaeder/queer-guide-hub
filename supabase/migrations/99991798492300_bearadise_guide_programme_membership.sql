-- The Bearadise city-wide guide explicitly lists independent promoters.
-- Only captured structured organizer identity plus a matching dedicated IBFF
-- edition occurrence may carry a festival parent or touch canonical dates.
-- Existing terminal decisions/captures are untouched. Pending legacy guide
-- receipts without this evidence are held, not rejected or relinked.
create or replace function api_private.bearadise_programme_title_key(p_title text)
returns text language sql immutable set search_path='' as $fn$
 select case x when 'bearadise love boat' then 'love boat' when 'tummy tuesday pv' then 'tummy tuesday' else x end
 from (select regexp_replace(lower(btrim(regexp_replace(p_title,'[[:space:]]+',' ','g'))),'^ibff ','') x) a
$fn$;
revoke all on function api_private.bearadise_programme_title_key(text) from public,anon,authenticated;
grant execute on function api_private.bearadise_programme_title_key(text) to service_role;

create or replace function api_private.bearadise_programme_membership_held(p_source text,p_raw jsonb,p_norm jsonb)
returns boolean language plpgsql stable set search_path='' as $fn$
declare guide_pattern text:='^https://(www[.])?bearadisemx[.]com/en/bear-week/?([?#].*)?$';
 ibff_pattern text:='^https://(www[.])?bearadisemx[.]com/en/festivals/ibff/?$';
 m jsonb:=p_raw->'membership';e jsonb:=p_raw->'event';scan jsonb:=p_raw->'scan';d jsonb;r jsonb;
 organizers jsonb;own_count integer;industry_count integer;total integer;
begin
 if p_source is distinct from 'festival-programme' then return false;end if;
 if not exists(select 1 from unnest(array[e->>'sourcePage',e->>'url',p_norm->>'website',p_norm#>>'{metadata,url}',
  p_norm#>>'{metadata,programme_membership,guide_url}',m->>'guide_url']) u where u~guide_pattern) then return false;end if;
 if p_raw->>'method' is distinct from 'structured' or p_norm#>>'{metadata,extraction_method}' is distinct from 'structured'
  or m is null or m is distinct from p_norm#>'{metadata,programme_membership}'
  or m->>'policy' is distinct from 'bearadise_ibff_guide:v1' or m->>'status' is distinct from 'verified'
  or m->>'guide_url' is distinct from 'https://bearadisemx.com/en/bear-week'
  or coalesce(e->>'sourcePage','') !~ guide_pattern
  or coalesce(scan->>'website','') !~ ibff_pattern
  or m->>'intended_festival_id' is distinct from scan->>'festival_id'
  or m->>'intended_edition_id' is distinct from scan->>'edition_id'
  or scan->>'festival_id' is distinct from p_norm#>>'{metadata,festival_id}'
  or scan->>'edition_id' is distinct from p_norm#>>'{metadata,edition_id}'
  or scan->>'edition_id' is distinct from p_norm->>'parent_event_id'
  or p_norm#>'{metadata,edition_candidate}' is distinct from 'false'::jsonb
  or nullif(btrim(e->>'title'),'') is null
  or e->>'title' is distinct from coalesce(p_norm->>'title',p_norm->>'name')
  or e->>'venueName' is distinct from p_norm->>'venue_name' then return true;end if;
 organizers:=e->'publisherOrganizers';
 if jsonb_typeof(organizers) is distinct from 'array' or organizers is distinct from m->'organizers' then return true;end if;
 select count(*),count(*) filter(where o->>'name'='Bearadise' and o->>'url'~'^https://(www[.])?bearadisemx[.]com/?$'),
   count(*) filter(where o->>'name'='Industry Nightclub' and o->>'url'~'^https://(www[.])?industryclubpv[.]com/?$')
 into total,own_count,industry_count from jsonb_array_elements(organizers)o;
 if own_count<>1 or total not in(1,2) or (total=2 and industry_count<>1) then return true;end if;
 d:=m->'dedicated';r:=d->'row';
 if d->>'url' is distinct from 'https://bearadisemx.com/en/festivals/ibff'
  or d->>'edition_start' is distinct from left(scan->>'start_date',10)
  or d->>'edition_end' is distinct from left(scan->>'end_date',10)
  or r->>'date' is distinct from left(e->>'start',10)
  or api_private.bearadise_programme_title_key(r->>'title') is distinct from api_private.bearadise_programme_title_key(e->>'title')
  or nullif(r->>'published_day','') is null or nullif(r->>'published_clock','') is null
  or (r->>'venue' is null and api_private.bearadise_programme_title_key(r->>'title') is distinct from 'tummy tuesday')
  or (r->>'venue' is not null and lower(btrim(r->>'venue')) is distinct from lower(btrim(e->>'venueName'))) then return true;end if;
 if not coalesce(pg_input_is_valid(e->>'start','timestamptz') and pg_input_is_valid(e->>'end','timestamptz')
  and pg_input_is_valid(r->>'start','timestamptz') and pg_input_is_valid(r->>'end','timestamptz')
  and pg_input_is_valid(p_norm->>'start_date','timestamptz') and pg_input_is_valid(p_norm->>'end_date','timestamptz'),false) then return true;end if;
 if (e->>'start')::timestamptz is distinct from (r->>'start')::timestamptz
  or (e->>'end')::timestamptz is distinct from (r->>'end')::timestamptz
  or (e->>'start')::timestamptz is distinct from (p_norm->>'start_date')::timestamptz
  or (e->>'end')::timestamptz is distinct from (p_norm->>'end_date')::timestamptz then return true;end if;
 -- Server-bound canonical edition; never trust a staged or inferred target.
 if not exists(select 1 from public.events parent join public.festivals f on f.id=parent.festival_id
  where parent.id::text=scan->>'edition_id' and f.id::text=scan->>'festival_id'
  and f.listed and f.merged_into_id is null and f.website~ibff_pattern
  and parent.parent_event_id is null and parent.duplicate_of_id is null
  and (parent.start_date at time zone 'UTC')::date::text=d->>'edition_start'
  and (parent.end_date at time zone 'UTC')::date::text=d->>'edition_end') then return true;end if;
 return false;
end;
$fn$;
revoke all on function api_private.bearadise_programme_membership_held(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.bearadise_programme_membership_held(text,jsonb,jsonb) to service_role;

do $patch$
declare d text;a text;b text;
begin
 d:=pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 a:=$a$  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);$a$;
 b:=$b$  -- Multi-promoter guide membership must be proven before touching canonical fields.
  IF api_private.bearadise_programme_membership_held(v_stage.source_name,v_stage.raw_data,v_stage.normalized_data) THEN
    event_id := NULL; action := 'deferred'; RETURN NEXT; RETURN;
  END IF;
  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Event commit membership guard anchor changed';end if;
  execute replace(d,a,b);
 end if;
 -- Do not repeatedly claim held rows or convert a hold to batch rejection.
 d:=pg_get_functiondef('public.commit_event_staging_batch(integer)'::regprocedure);
 a:=$a$      AND disposition IN ('pending','approved')$a$;
 b:=a||$b$
      AND NOT api_private.bearadise_programme_membership_held(source_name,raw_data,normalized_data)$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Event batch membership guard anchor changed';end if;
  execute replace(d,a,b);
 end if;
 -- No JEV auto-rejection or approval of a known third-party/unknown guide item.
 d:=pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure);
 a:=$a$ if q='staging' then$a$;
 b:=a||$b$
 if api_private.bearadise_programme_membership_held(s->>'source_name',s->'raw_data',s->'normalized_data') then
  return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
    'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(c.fingerprint),
    'blocker','festival_programme_membership_requires_review');
 end if;$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'JEV staging membership guard anchor changed';end if;
  execute replace(d,a,b);
 end if;
 d:=pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure);
 a:=$a$and (s.source_name is distinct from 'festival-programme'$a$;
 b:=$b$and not api_private.bearadise_programme_membership_held(s.source_name,s.raw_data,s.normalized_data)
    and (s.source_name is distinct from 'festival-programme'$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Review autonomy membership guard anchor changed';end if;
  execute replace(d,a,b);
 end if;
 d:=pg_get_functiondef('api_private.review_job_reason_needs_input(text,integer,text)'::regprocedure);
 a:=$a$'city_lifecycle_requires_human_review'::text$a$;
 b:=a||$b$, 'festival_programme_membership_requires_review'::text$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'JEV blocked-reason membership guard anchor changed';end if;
  execute replace(d,a,b);
 end if;
end $patch$;

-- Written explanation for the new source-scoped validation warning. Retain
-- any existing editorial wording; a re-run must not overwrite a human edit.
insert into public.pipeline_explanations(key,title,body,what_now,severity) values
('pipeline-validate:W_FESTIVAL_PROGRAMME_PROMOTER_MEMBERSHIP',
 'Verify the festival and promoter',
 'The city-wide Bear Week guide includes events from independent promoters. This occurrence has no unique corroborated organizer and matching dedicated IBFF programme receipt, so its festival membership is held. No event or parent link is published from this finding.',
 'Compare the named promoter and the exact occurrence with the dedicated IBFF programme. Keep independent events separate and do not approve a festival link or update event times until the source evidence agrees.',
 'warning')
on conflict(key) do nothing;

do $verify$
begin
 if not exists(select 1 from public.pipeline_explanations
  where key='pipeline-validate:W_FESTIVAL_PROGRAMME_PROMOTER_MEMBERSHIP' and active and severity='warning') then
  raise exception 'Festival promoter membership warning explanation missing or inactive';
 end if;
end $verify$;
