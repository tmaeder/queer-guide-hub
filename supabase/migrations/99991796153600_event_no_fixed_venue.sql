-- Venue link review: close cases whose event location is not a venue.
--
-- 686 of 688 open venue_link_candidate cases had no candidate at all, and the
-- research worker had already looked at 522 of them ("No canonical venue
-- candidates in the same city and country"). Most labels name a parade route,
-- a city centre, a street, a park or square, or the event's own city. None of
-- those can be linked to one venue row, so the case could only wait.
--
-- api_private.event_location_label_kind() names that shape. It returns null
-- whenever the label could still be a real place of business: a building or
-- business noun in the label or the first address segment, a house number,
-- or a live venue with the same name in the event's city. Never writes
-- venue_id. A changed venue_name is re-evaluated by the producers.
--
-- The 2 Hamburger Mary's events waited because the venue existed twice:
-- efb08345 (filed under Los Angeles) duplicates 3fcf0e80 (West Hollywood,
-- same address, phone and website). The duplicate is merged through the
-- reversible merge core and the 2 events are linked to the survivor.
set local lock_timeout='5s';

create or replace function api_private.event_location_label_kind(
  p_venue_name text,p_address text,p_city_id uuid,p_country_id uuid)
returns text language sql stable set search_path='' as $fn$
 with n as (select btrim(p_venue_name) v,
   btrim(split_part(p_venue_name,',',1)) head,
   btrim(split_part(coalesce(p_address,''),',',1)) addr_head)
 select case
  when n.v is null or n.v='' then null
  when regexp_replace(n.v||' | '||n.addr_head,'city cent(re|er)','','gi') ~* '(cent(er|re)\M|\mhall\M|theat|\marena\M|hotel|\mclub\M|\mbar\M|church|museum|librar|cinema|\mkino\M|studio|\mhouse\M|hospital|college|universit|stadium|pavil|palladium|resort|lodge|restaurant|sauna|\minn\M|\mcafe|\mcafé|brewery|gallery|\mspa\M|castle)'
   then null
  when n.v ~ '^\d' or n.addr_head ~ '\d' then null
  when exists(select 1 from public.venues x where x.duplicate_of_id is null and x.closed_at is null
    and x.city_id=p_city_id and public.dedup_despace(x.name) in (public.dedup_despace(n.v),public.dedup_despace(n.head)))
   then null
  when n.v ~ '\S\s+(to|→)\s+\S' then 'route'
  when n.v ~* '(\mcity cent(re|er)\M|^downtown\M|\mcitywide\M|\mmultiple venues\M|\mvarious (venues|locations)\M|\mverschiedene locations\M|\mgay village\M|^across\s)' then 'area'
  when n.v !~ '\d' and (n.head ~* '(\s(street|avenue|boulevard|blvd|road|drive)|stra(ss|ß)e)$'
    or n.head ~* '^(avenida|calle|rua|via|paseo|carrera)\s') then 'street'
  when n.v !~ '\d' and n.head ~* '(\s(park|plaza|square|gardens|green|common|lawns|esplanade)|platz)$|^(plaza|place|plaça|praça|piazza|parque|parco|esplanade)\s'
   then 'park_or_square'
  when exists(select 1 from public.cities c where c.id=p_city_id
    and public.dedup_despace(c.name)=public.dedup_despace(n.head)) then 'own_city'
  end
 from n;
$fn$;
revoke all on function api_private.event_location_label_kind(text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function api_private.event_location_label_kind(text,text,uuid,uuid) to service_role;

create or replace function api_private.reconcile_event_no_fixed_venue(p_batch integer default 200,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;v_after jsonb;v_limit integer:=greatest(0,least(coalesce(p_batch,0),300));
 n_q integer:=0;n_i integer:=0;kinds jsonb:='{}';
begin
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution'))
 then return jsonb_build_object('skipped','already_running');end if;

 for r in
  select q.id,to_jsonb(q) before_row,k.kind
  from public.review_queue q join public.events e on e.id=q.entity_id
  cross join lateral (select api_private.event_location_label_kind(e.venue_name,e.address,e.city_id,e.country_id) kind) k
  where q.entity_type='event' and q.review_type='venue_link_candidate' and q.status='pending'
   and q.resolved_by is null and q.resolved_at is null and e.venue_id is null and k.kind is not null
   and not (coalesce(q.details,'{}'::jsonb) ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'])
   and coalesce(q.details->>'hard_blocker','false')<>'true'
   and not exists(select 1 from public.event_quality_issues i where i.event_id=e.id
    and i.issue_code='NAMED_VENUE_UNLINKED' and (i.reviewed_by is not null or i.status='open' and (
     i.reviewed_at is not null or i.resolved_at is not null or i.resolution is not null
     or coalesce(i.evidence,'{}'::jsonb) ?| array['manual_hold','manual_review_required','governance_resolution']
     or i.evidence->>'hard_blocker'='true')))
   and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
    and h.actor_kind='human' and h.changed_fields&&array['venue_id','venue_name','address'])
   and not exists(select 1 from public.admin_review_cases c
    join public.admin_review_research_jobs j on j.case_id=c.id
    where c.active and c.item->>'id'=q.id::text and j.status='running' and j.lease_expires_at>now())
  order by q.created_at,q.id limit v_limit for update of q skip locked
 loop
  n_q:=n_q+1;kinds:=jsonb_set(kinds,array[r.kind],to_jsonb(coalesce((kinds->>r.kind)::integer,0)+1));
  if p_dry_run is distinct from false then continue;end if;
  update public.review_queue set status='resolved',resolved_at=now(),
   details=details||jsonb_build_object('resolution','no_fixed_venue','location_kind',r.kind,
    'resolved_automatically',true,'human_reviewed',false)
   where id=r.id returning to_jsonb(review_queue) into v_after;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_queue',r.id,'event_no_fixed_venue',r.before_row,v_after);
 end loop;

 for r in
  select i.id,i.event_id,to_jsonb(i) before_row,k.kind
  from public.event_quality_issues i join public.events e on e.id=i.event_id
  cross join lateral (select api_private.event_location_label_kind(e.venue_name,e.address,e.city_id,e.country_id) kind) k
  where i.issue_code='NAMED_VENUE_UNLINKED' and i.status='open' and i.detector='event-quality-scan'
   and i.reviewed_by is null and i.reviewed_at is null and i.resolution is null and i.resolved_at is null
   and not (coalesce(i.evidence,'{}'::jsonb) ?| array['manual_hold','manual_review_required','governance_resolution'])
   and coalesce(i.evidence->>'hard_blocker','false')<>'true'
   and e.venue_id is null and k.kind is not null
   and not exists(select 1 from public.review_queue q where q.entity_type='event' and q.entity_id=e.id
    and q.review_type='venue_link_candidate' and q.status='pending')
  order by i.id limit v_limit for update of i skip locked
 loop
  n_i:=n_i+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.event_quality_issues set status='resolved',resolved_at=now(),
   resolution='Automatic: the event location is a '||replace(r.kind,'_',' ')||', not a single venue.'
   where id=r.id returning to_jsonb(event_quality_issues) into v_after;
  update public.event_quality_current set issue_codes=array_remove(issue_codes,'NAMED_VENUE_UNLINKED'),
   open_issue_codes=array_remove(open_issue_codes,'NAMED_VENUE_UNLINKED') where event_id=r.event_id;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event_quality_issue',r.id,'event_no_fixed_venue',r.before_row,v_after);
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'review_rows',n_q,'quality_issues',n_i,'kinds',kinds);
end $fn$;
revoke all on function api_private.reconcile_event_no_fixed_venue(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_event_no_fixed_venue(integer,boolean) to service_role;

-- Producers: never ask for a venue link on such a label again.
do $patch$
declare
 definition text;code text;target record;
 anchor text:='not api_private.event_source_lists_multiple_venues(e.id,e.data_source,e.external_id,e.venue_name,e.address)';
 addition text:=' and api_private.event_location_label_kind(e.venue_name,e.address,e.city_id,e.country_id) is null';
begin
 for target in select * from (values
   ('public.event_quality_findings(uuid)'::regprocedure),
   ('public.find_event_venue_candidates(integer,boolean)'::regprocedure)) t(fn) loop
  definition:=pg_get_functiondef(target.fn);
  code:=regexp_replace(pg_get_functiondef(target.fn),'--[^'||chr(10)||']*','','g');
  if position(addition in code)>0 then continue;end if;
  if (length(code)-length(replace(code,anchor,'')))/length(anchor)<>1
   or (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
  then raise exception 'Venue link exclusion anchor changed in %',target.fn;end if;
  execute replace(definition,anchor,anchor||addition);
 end loop;
end $patch$;

do $patch$
declare
 definition text:=pg_get_functiondef('public.reconcile_event_venue_link_reviews()'::regprocedure);
 code text:=regexp_replace(pg_get_functiondef('public.reconcile_event_venue_link_reviews()'::regprocedure),'--[^'||chr(10)||']*','','g');
 sel text:='SELECT e.id,e.venue_name,e.field_provenance,e.data_source,e.external_id,e.address FROM public.events e';
 skip text:='v_event.address) THEN CONTINUE;END IF;';
 addition text:='v_event.address)
   OR api_private.event_location_label_kind(v_event.venue_name,v_event.address,v_event.city_id,v_event.country_id) IS NOT NULL THEN CONTINUE;END IF;';
begin
 if position('event_location_label_kind' in code)>0 then return;end if;
 if (length(code)-length(replace(code,sel,'')))/length(sel)<>1
  or (length(code)-length(replace(code,skip,'')))/length(skip)<>1
  or (length(definition)-length(replace(definition,sel,'')))/length(sel)<>1
  or (length(definition)-length(replace(definition,skip,'')))/length(skip)<>1
 then raise exception 'Venue link review producer changed';end if;
 execute replace(replace(definition,sel,replace(sel,'e.address FROM','e.address,e.city_id,e.country_id FROM')),skip,addition);
end $patch$;

do $hook$
declare definition text;code text;anchor text:=$anchor$jsonb_build_object('dry_run',p_dry_run,$anchor$;
begin
 definition:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 code:=regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position('reconcile_event_no_fixed_venue' in code)>0 then return;end if;
 if (length(code)-length(replace(code,anchor,'')))/length(anchor)<>1
  or (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Automatic resolution return contract changed';end if;
 execute replace(definition,anchor,'jsonb_build_object(''event_no_fixed_venue'',api_private.reconcile_event_no_fixed_venue(v_limit,p_dry_run)) || '||anchor);
end $hook$;

insert into public.automation_accuracy_rules(reason,verifier) values('event_no_fixed_venue','person')
on conflict do nothing;

-- Hamburger Mary's: one place, two rows.
do $merge$
declare v_keep uuid:='3fcf0e80-008e-4255-97cb-e24b029ec833';v_drop uuid:='efb08345-5d66-4ae5-be71-8fb90404d37b';r record;v_after jsonb;
begin
 if exists(select 1 from public.venues where id=v_drop and duplicate_of_id is null)
  and exists(select 1 from public.venues where id=v_keep and duplicate_of_id is null and closed_at is null)
  and (select public.haversine_m(a.latitude,a.longitude,b.latitude,b.longitude)<100
       and a.phone=b.phone and a.website=b.website
       from public.venues a,public.venues b where a.id=v_keep and b.id=v_drop) then
  perform public._venue_merge_core(v_keep,v_drop,null);
 end if;
 for r in select e.id,to_jsonb(e) before_row from public.events e join public.venues v on v.id=v_keep
  where e.id in ('401e6e8f-c600-49f2-b471-1a1002bebe1c','da744f54-059e-482e-9fbf-bc4cbbda38bc')
   and e.venue_id is null and e.venue_name='Hamburger Mary''s - West Hollywood' and e.city_id=v.city_id
   and public.haversine_m(e.latitude,e.longitude,v.latitude,v.longitude)<100
  for update of e loop
  update public.events set venue_id=v_keep where id=r.id returning to_jsonb(events) into v_after;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event',r.id,'venue_linked_after_duplicate_merge',r.before_row,v_after);
 end loop;
end $merge$;

do $verify$
begin
 if api_private.event_location_label_kind('Hove Lawns to Preston Park',null,null,null) is distinct from 'route'
  or api_private.event_location_label_kind('Palladium Times Square',null,null,null) is not null
  or api_private.event_location_label_kind('535 Means Street',null,null,null) is not null
 then raise exception 'event_no_fixed_venue P1: label classifier';end if;
 if position('event_location_label_kind' in regexp_replace(pg_get_functiondef('public.reconcile_event_venue_link_reviews()'::regprocedure),'--[^'||chr(10)||']*','','g'))=0
  or position('event_location_label_kind' in regexp_replace(pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure),'--[^'||chr(10)||']*','','g'))=0
  or position('event_location_label_kind' in regexp_replace(pg_get_functiondef('public.find_event_venue_candidates(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g'))=0
  or position('reconcile_event_no_fixed_venue' in regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g'))=0
 then raise exception 'event_no_fixed_venue P2: producer or hook not patched';end if;
 if not exists(select 1 from public.automation_accuracy_rules where reason='event_no_fixed_venue')
 then raise exception 'event_no_fixed_venue P3: accuracy rule missing';end if;
 if exists(select 1 from public.venues where id='efb08345-5d66-4ae5-be71-8fb90404d37b' and duplicate_of_id is null)
 then raise exception 'event_no_fixed_venue P4: duplicate venue not merged';end if;
end $verify$;
