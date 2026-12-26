-- Review decisions for cases where neither "approve" nor "reject" is true:
--   no_fixed_venue        the event has no single venue (it moves, uses several, or it is not announced)
--   date_unconfirmed      the organiser has not confirmed the date; readers see "Expected <month>"
--   not_a_city            the record is a region, forest or other area; it stays as a hidden reference
--   image_rights_missing  the proposed photo has no permission or licence
-- Each one stores what is true, removes the case without confirming anything, keeps it from coming
-- back while the evidence is unchanged, and can be undone.
-- Design: docs/architecture/review-decision-outcomes.md

create table if not exists api_private.review_outcome_actions(
 id bigint generated always as identity primary key,
 batch_id uuid not null,
 outcome text not null check(outcome in ('no_fixed_venue','date_unconfirmed','not_a_city','image_rights_missing')),
 kind text,
 entity_type text not null,
 entity_id uuid not null,
 target_id uuid not null,
 before jsonb not null default '{}',
 case_ids uuid[] not null default '{}',
 actor_id uuid not null,
 note text,
 created_at timestamptz not null default now(),
 undone_at timestamptz,
 unique(batch_id,target_id)
);
create index if not exists review_outcome_actions_entity on api_private.review_outcome_actions(entity_type,entity_id,outcome) where undone_at is null;
alter table api_private.review_outcome_actions enable row level security;
revoke all on api_private.review_outcome_actions from public,anon,authenticated;

-- A person said the date is not confirmed. Holds only for that exact start, and only until 30 days
-- before it: then the "is it still on?" question is asked again.
create or replace function api_private.event_date_reviewed_unconfirmed(p_date_status text,p_provenance jsonb,p_start timestamptz)
returns boolean language sql stable set search_path='' as $fn$
 select coalesce(p_date_status='projected' and p_provenance#>>'{date_status,source}'='human_review'
  and p_provenance#>>'{date_status,start_epoch}'=extract(epoch from p_start)::bigint::text
  and p_start>now()+interval '30 days',false)
$fn$;
revoke all on function api_private.event_date_reviewed_unconfirmed(text,jsonb,timestamptz) from public,anon,authenticated;

-- A new website may carry other terms, so the block is tied to the site that was reviewed.
create or replace function api_private.image_rights_missing(p_entity_type text,p_entity_id uuid,p_website text)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from api_private.review_outcome_actions a where a.entity_type=p_entity_type and a.entity_id=p_entity_id
  and a.outcome='image_rights_missing' and a.undone_at is null and a.before->>'website' is not distinct from p_website)
$fn$;
revoke all on function api_private.image_rights_missing(text,uuid,text) from public,anon,authenticated;

-- Close the worklist cases of one record whose findings are all gone, and return them for undo.
create or replace function api_private.close_finished_review_cases(p_entity_id uuid) returns uuid[]
language plpgsql set search_path='' as $fn$
declare v uuid[];
begin
 with closed as (
  update public.admin_review_cases c set active=false,updated_at=now()
  where c.active and c.item->>'entity_id'=p_entity_id::text and jsonb_typeof(c.members)='array'
   and not exists(select 1 from jsonb_array_elements(c.members) m
    where public.admin_review_item(m->>'queue_type',(m->>'id')::uuid) is not null)
  returning c.id)
 select coalesce(array_agg(id),'{}') into v from closed;
 return v;
end $fn$;
revoke all on function api_private.close_finished_review_cases(uuid) from public,anon,authenticated;

create or replace function api_private.sync_open_event_issue_codes(p_event_id uuid) returns void
language sql set search_path='' as $fn$
 update public.event_quality_current q set open_issue_codes=coalesce((select array_agg(i.issue_code order by i.issue_code)
  from public.event_quality_issues i where i.event_id=p_event_id and i.status='open'),'{}') where q.event_id=p_event_id
$fn$;
revoke all on function api_private.sync_open_event_issue_codes(uuid) from public,anon,authenticated;

create or replace function api_private.apply_no_fixed_venue(p_event_id uuid,p_updated_at timestamptz,p_kind text,p_note text)
returns jsonb language plpgsql set search_path='' as $fn$
declare e public.events; i public.event_quality_issues; v_reviews uuid[]; v_evidence jsonb; v_text text; v_new boolean:=false; v_profile uuid;
begin
 if p_kind is null or p_kind not in ('changes','several','not_announced') then raise exception 'Say why the event has no fixed venue';end if;
 select * into e from public.events where id=p_event_id for update;
 if not found or p_updated_at is null or e.updated_at is distinct from p_updated_at then
  raise exception 'Event changed. Reload before saving.' using errcode='40001';end if;
 if e.venue_id is not null or e.landmark_id is not null then raise exception 'This event already has a location';end if;
 if e.duplicate_of_id is not null then raise exception 'This event was merged into another one';end if;
 select coalesce(array_agg(id),'{}') into v_reviews from public.review_queue where entity_type='event' and entity_id=e.id
  and review_type='venue_link_candidate' and status='pending';
 select * into i from public.event_quality_issues where event_id=e.id and issue_code='NAMED_VENUE_UNLINKED' and status='open' for update;
 if i.id is null and cardinality(v_reviews)=0 then raise exception 'This event is no longer waiting for a venue';end if;
 -- Same evidence the detector writes, so the decision holds until the name or city changes.
 v_evidence:=jsonb_build_object('venue_name',e.venue_name,'city_id',e.city_id);
 v_text:='No fixed venue: '||case p_kind when 'changes' then 'the location changes' when 'several' then 'several venues'
  else 'not announced yet' end||coalesce('. '||nullif(btrim(p_note),''),'');
 if i.id is null then
  insert into public.event_quality_issues(event_id,dimension,issue_code,severity,status,evidence,evidence_hash)
  values(e.id,'linkage','NAMED_VENUE_UNLINKED','medium','open',v_evidence,md5(v_evidence::text)) returning * into i;
  v_new:=true;
 end if;
 update public.event_quality_issues set status='accepted',evidence=v_evidence,evidence_hash=md5(v_evidence::text),
  resolution=v_text,resolved_at=null,reviewed_at=now(),reviewed_by=auth.uid() where id=i.id;
 select id into v_profile from public.profiles where user_id=auth.uid();
 update public.review_queue set status='resolved',resolved_at=now(),resolved_by=v_profile,
  details=coalesce(details,'{}')||jsonb_build_object('resolution','no_fixed_venue','location_kind',p_kind,'review_note',nullif(btrim(p_note),''))
 where id=any(v_reviews);
 perform api_private.sync_open_event_issue_codes(e.id);
 if not api_private.event_has_accepted_location_review(e.id) then raise exception 'The decision was not stored';end if;
 return jsonb_build_object('issue_id',i.id,'issue_created',v_new,'evidence',i.evidence,'evidence_hash',i.evidence_hash,
  'review_ids',to_jsonb(v_reviews));
end $fn$;
revoke all on function api_private.apply_no_fixed_venue(uuid,timestamptz,text,text) from public,anon,authenticated;

create or replace function api_private.apply_date_unconfirmed(p_event_id uuid,p_updated_at timestamptz,p_note text)
returns jsonb language plpgsql set search_path='' as $fn$
declare e public.events; v_after public.events; v_issues uuid[];
begin
 select * into e from public.events where id=p_event_id for update;
 if not found or p_updated_at is null or e.updated_at is distinct from p_updated_at then
  raise exception 'Event changed. Reload before saving.' using errcode='40001';end if;
 if e.duplicate_of_id is not null or coalesce(e.status,'active')<>'active' then raise exception 'This event is no longer active';end if;
 if e.start_date is null or e.start_date<=now()+interval '30 days' then
  raise exception 'The event starts within 30 days. Check the organiser page and confirm, correct or cancel it.';end if;
 select coalesce(array_agg(id),'{}') into v_issues from public.event_quality_issues
  where event_id=e.id and issue_code='LIVENESS_STALE' and status='open';
 update public.events set date_status='projected',updated_at=clock_timestamp(),
  field_provenance=coalesce(field_provenance,'{}')||jsonb_build_object('date_status',jsonb_strip_nulls(jsonb_build_object(
   'value','projected','source','human_review','actor_kind','human','reviewed_at',now(),
   'start_epoch',extract(epoch from e.start_date)::bigint::text,'note',nullif(btrim(p_note),''))))
 where id=e.id;
 update public.event_quality_issues set status='resolved',resolved_at=now(),reviewed_at=now(),reviewed_by=auth.uid(),
  resolution='Date not confirmed by the organiser; shown as expected month'||coalesce('. '||nullif(btrim(p_note),''),'')
 where id=any(v_issues);
 perform api_private.sync_open_event_issue_codes(e.id);
 select * into v_after from public.events where id=e.id;
 if not api_private.event_date_reviewed_unconfirmed(v_after.date_status,v_after.field_provenance,v_after.start_date) then
  raise exception 'The decision was not stored';end if;
 return jsonb_build_object('date_status',e.date_status,'provenance',e.field_provenance->'date_status','issue_ids',to_jsonb(v_issues));
end $fn$;
revoke all on function api_private.apply_date_unconfirmed(uuid,timestamptz,text) from public,anon,authenticated;

create or replace function api_private.apply_not_a_city(p_city_id uuid,p_updated_at timestamptz,p_note text)
returns jsonb language plpgsql set search_path='' as $fn$
declare c public.cities; v_status text;
begin
 select * into c from public.cities where id=p_city_id for update;
 if not found or p_updated_at is null or c.updated_at is distinct from p_updated_at then
  raise exception 'Place changed. Reload before saving.' using errcode='40001';end if;
 if c.duplicate_of_id is not null or c.shell_status='merged' then raise exception 'This place was merged into another one';end if;
 if c.is_capital or c.is_regional_capital then raise exception 'This record is marked as a capital city. Correct that first.';end if;
 perform public.geo_cms_verify(c.id);
 if (select checks->>'country_match' from public.geo_cms_verifications where place_id=c.id) is distinct from 'true' then
  raise exception 'Correct the country or coordinates before keeping this place as a hidden reference';end if;
 update public.cities set seo_indexable=false,updated_at=clock_timestamp(),
  field_provenance=coalesce(field_provenance,'{}')||jsonb_build_object('city_place_audit',
   coalesce(field_provenance->'city_place_audit','{}')||jsonb_build_object('status','reference_only',
    'reason','human_non_settlement_reference','fingerprint',public.geo_cms_fingerprint(c.id),
    'actor_id',auth.uid(),'at',now(),'note',nullif(btrim(p_note),'')))
 where id=c.id;
 perform public.geo_cms_verify(c.id);
 select status into v_status from public.geo_cms_verifications where place_id=c.id;
 if v_status in ('review','stale','missing') then raise exception 'The place check still fails: %',
  (select checks->>'reason' from public.geo_cms_verifications where place_id=c.id);end if;
 return jsonb_build_object('seo_indexable',c.seo_indexable,'audit',c.field_provenance->'city_place_audit');
end $fn$;
revoke all on function api_private.apply_not_a_city(uuid,timestamptz,text) from public,anon,authenticated;

create or replace function api_private.apply_image_rights_missing(p_review_id uuid,p_note text)
returns jsonb language plpgsql set search_path='' as $fn$
declare r public.entity_review_queue; v_website text; v_asset uuid; v_flagged boolean;
begin
 select * into r from public.entity_review_queue where id=p_review_id and status='open' for update;
 if not found then raise exception 'This photo is no longer waiting for a decision';end if;
 if r.field<>'cover_photo' or r.entity_type not in ('venue','organization') then raise exception 'This is not a photo proposal';end if;
 if r.proposed_value->>'source' is distinct from 'venue_website' then
  raise exception 'This photo comes with a stated licence. Reject it if the licence or the picture is wrong.';end if;
 if r.entity_type='venue' then select website into v_website from public.venues where id=r.entity_id;
 else select website into v_website from public.organizations where id=r.entity_id;end if;
 perform api_private.reject_entity_review(r.id,'Image rights missing: no permission or licence'||coalesce('. '||nullif(btrim(p_note),''),''));
 if pg_input_is_valid(r.proposed_value->>'asset_id','uuid') then
  -- The stored copy must not be picked up elsewhere. A picture already in use is left alone.
  update public.image_assets a set is_flagged=true,flagged_reason='rights_missing'
  where a.id=(r.proposed_value->>'asset_id')::uuid and not coalesce(a.is_flagged,false)
   and not exists(select 1 from public.image_asset_links l where l.asset_id=a.id)
  returning a.id into v_asset;
 end if;
 return jsonb_build_object('website',v_website,'asset_id',v_asset);
end $fn$;
revoke all on function api_private.apply_image_rights_missing(uuid,text) from public,anon,authenticated;

create or replace function public.decide_admin_review_outcome(
 p_batch_id uuid,p_outcome text,p_targets jsonb,p_kind text default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_started timestamptz:=clock_timestamp(); t record; v_id uuid; v_before jsonb; v_type text; v_entity uuid;
 v_done jsonb:='[]'; v_failed jsonb:='[]'; v_remaining jsonb:='[]';
begin
 perform api_private.assert_venue_bundle_admin();
 if p_outcome is null or p_outcome not in ('no_fixed_venue','date_unconfirmed','not_a_city','image_rights_missing') then
  raise exception 'Unknown decision';end if;
 if p_batch_id is null or jsonb_typeof(p_targets) is distinct from 'array' or jsonb_array_length(p_targets) not between 1 and 1000 then
  raise exception 'Choose at least one record';end if;
 if p_outcome in ('not_a_city','image_rights_missing') and jsonb_array_length(p_targets)>1 then
  raise exception 'Decide these records one at a time';end if;
 if length(coalesce(p_note,''))>1000 then raise exception 'The note is too long';end if;
 if exists(select 1 from api_private.review_outcome_actions a where a.batch_id=p_batch_id
  and (a.actor_id<>auth.uid() or a.outcome<>p_outcome or a.undone_at is not null)) then
  raise exception 'This batch belongs to another decision';end if;
 for t in select value item from jsonb_array_elements(p_targets) with ordinality order by ordinality loop
  if clock_timestamp()>v_started+interval '4 seconds' then v_remaining:=v_remaining||jsonb_build_array(t.item);continue;end if;
  begin
   v_id:=(t.item->>'id')::uuid;
   if v_id is null then raise exception 'Record id missing';end if;
   if exists(select 1 from api_private.review_outcome_actions a where a.batch_id=p_batch_id and a.target_id=v_id) then
    v_done:=v_done||to_jsonb(v_id);continue;end if;
   v_entity:=v_id;
   if p_outcome='no_fixed_venue' then v_type:='event';
    v_before:=api_private.apply_no_fixed_venue(v_id,(t.item->>'updated_at')::timestamptz,p_kind,p_note);
   elsif p_outcome='date_unconfirmed' then v_type:='event';
    v_before:=api_private.apply_date_unconfirmed(v_id,(t.item->>'updated_at')::timestamptz,p_note);
   elsif p_outcome='not_a_city' then v_type:='city';
    v_before:=api_private.apply_not_a_city(v_id,(t.item->>'updated_at')::timestamptz,p_note);
   else
    v_before:=api_private.apply_image_rights_missing(v_id,p_note);
    select entity_type,entity_id into v_type,v_entity from public.entity_review_queue where id=v_id;
   end if;
   insert into api_private.review_outcome_actions(batch_id,outcome,kind,entity_type,entity_id,target_id,before,case_ids,actor_id,note)
   values(p_batch_id,p_outcome,p_kind,v_type,v_entity,v_id,v_before,api_private.close_finished_review_cases(v_entity),
    auth.uid(),nullif(btrim(p_note),''));
   insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
   values('review-outcome',v_id,auth.uid(),p_outcome,nullif(btrim(p_note),''));
   v_done:=v_done||to_jsonb(v_id);
  exception when raise_exception or integrity_constraint_violation or data_exception or serialization_failure
   or no_data_found or lock_not_available then
   v_failed:=v_failed||jsonb_build_array(jsonb_build_object('id',t.item->>'id','error',sqlerrm));
  end;
 end loop;
 return jsonb_build_object('ok',true,'batch_id',p_batch_id,'saved',v_done,'failed',v_failed,'remaining',v_remaining);
end $fn$;

-- Undo reopens the case. A record that somebody changed since is left alone and reported.
create or replace function public.undo_admin_review_outcome(p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_started timestamptz:=clock_timestamp(); a api_private.review_outcome_actions; b jsonb; e public.events; c public.cities;
 v_undone integer:=0; v_skipped jsonb:='[]'; v_remaining integer; v_seen bigint:=0; n integer;
begin
 perform api_private.assert_venue_bundle_admin();
 if not exists(select 1 from api_private.review_outcome_actions where batch_id=p_batch_id) then raise exception 'This decision does not exist';end if;
 loop
  exit when clock_timestamp()>v_started+interval '4 seconds';
  select * into a from api_private.review_outcome_actions x where x.batch_id=p_batch_id and x.undone_at is null
   and x.id>v_seen order by x.id limit 1 for update;
  exit when not found;
  v_seen:=a.id; b:=a.before;
  begin
   if a.outcome='no_fixed_venue' then
    if (b->>'issue_created')::boolean then
     delete from public.event_quality_issues where id=(b->>'issue_id')::uuid and status='accepted';
    else
     update public.event_quality_issues set status='open',resolution=null,resolved_at=null,reviewed_at=null,reviewed_by=null,
      evidence=b->'evidence',evidence_hash=b->>'evidence_hash' where id=(b->>'issue_id')::uuid and status='accepted';
    end if;
    get diagnostics n=row_count;
    if n=0 then raise exception 'The event changed since and is already back in review';end if;
    update public.review_queue q set status='pending',resolved_at=null,resolved_by=null,
     details=coalesce(details,'{}')-array['resolution','location_kind','review_note']
    where q.id in (select value::uuid from jsonb_array_elements_text(b->'review_ids')) and q.status='resolved'
     and not exists(select 1 from public.review_queue o where o.entity_type='event' and o.entity_id=a.entity_id
      and o.review_type='venue_link_candidate' and o.status='pending');
    perform api_private.sync_open_event_issue_codes(a.entity_id);
   elsif a.outcome='date_unconfirmed' then
    select * into strict e from public.events where id=a.entity_id for update;
    if e.date_status<>'projected' or e.field_provenance#>>'{date_status,source}' is distinct from 'human_review' then
     raise exception 'The date was confirmed or changed since';end if;
    update public.events set date_status=b->>'date_status',updated_at=clock_timestamp(),
     field_provenance=(field_provenance-'date_status')||case when jsonb_typeof(b->'provenance')='object'
      then jsonb_build_object('date_status',b->'provenance') else '{}'::jsonb end where id=e.id;
    update public.event_quality_issues i set status='open',resolution=null,resolved_at=null,reviewed_at=null,reviewed_by=null
    where i.id in (select value::uuid from jsonb_array_elements_text(b->'issue_ids')) and i.status='resolved'
     and not exists(select 1 from public.event_quality_issues o where o.event_id=i.event_id and o.issue_code=i.issue_code and o.status='open');
    perform api_private.sync_open_event_issue_codes(a.entity_id);
   elsif a.outcome='not_a_city' then
    select * into strict c from public.cities where id=a.entity_id for update;
    if c.duplicate_of_id is not null or c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only' then
     raise exception 'The place was changed since';end if;
    update public.cities set seo_indexable=(b->>'seo_indexable')::boolean,updated_at=clock_timestamp(),
     field_provenance=(field_provenance-'city_place_audit')||case when jsonb_typeof(b->'audit')='object'
      then jsonb_build_object('city_place_audit',b->'audit') else '{}'::jsonb end where id=c.id;
    perform public.geo_cms_verify(c.id);
   else
    update public.entity_review_queue q set status='open',reviewer_id=null,reviewed_at=null,reviewer_note=null
    where q.id=a.target_id and q.status='rejected' and not exists(select 1 from public.entity_review_queue o
     where o.entity_type=q.entity_type and o.entity_id=q.entity_id and o.field=q.field and o.status='open');
    get diagnostics n=row_count;
    if n=0 then raise exception 'Another photo is already waiting for this record';end if;
    update public.image_assets set is_flagged=false,flagged_reason=null
    where id=(b->>'asset_id')::uuid and flagged_reason='rights_missing';
   end if;
   update public.admin_review_cases set active=true,updated_at=now() where id=any(a.case_ids);
   update api_private.review_outcome_actions set undone_at=now() where id=a.id;
   insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
   values('review-outcome',a.target_id,auth.uid(),'reopen','Undone: '||a.outcome);
   v_undone:=v_undone+1;
  exception when raise_exception or integrity_constraint_violation or data_exception or no_data_found or lock_not_available then
   v_skipped:=v_skipped||jsonb_build_array(jsonb_build_object('id',a.target_id,'error',sqlerrm));
  end;
 end loop;
 select count(*) into v_remaining from api_private.review_outcome_actions x
 where x.batch_id=p_batch_id and x.undone_at is null and x.id>v_seen;
 return jsonb_build_object('ok',true,'undone',v_undone,'skipped',v_skipped,'remaining',v_remaining);
end $fn$;

do $grants$ declare f text;
begin
 foreach f in array array['public.decide_admin_review_outcome(uuid,text,jsonb,text,text)','public.undo_admin_review_outcome(uuid)'] loop
  execute format('revoke all on function %s from public,anon',f);
  execute format('grant execute on function %s to authenticated,service_role',f);
  if has_function_privilege('anon',f,'execute') then raise exception 'anon can call %',f;end if;
 end loop;
end $grants$;

-- Keep decided cases from coming back. Patched from the live definitions, never restated.
-- functiondef-assert-ok: the anchor count and the already-patched check must read the same raw source that replace() rewrites and executes.
do $patch$
declare p record; v_src text;
begin
 for p in select * from (values
  -- The nightly linker neither links nor queues an event a person said has no fixed venue.
  ('public.find_event_venue_candidates(integer,boolean)',
   'and not api_private.event_has_verified_nonfixed_location(e.id,e.field_provenance)',
   'and not api_private.event_has_accepted_location_review(e.id) and not api_private.event_has_verified_nonfixed_location(e.id,e.field_provenance)'),
  -- "Is it still on?" is not asked about a date a person marked as unconfirmed, until 30 days before.
  ('public.event_quality_findings(uuid)',
   'and (last_verified_at is null or last_verified_at<now()-interval ''7 days'')',
   'and (last_verified_at is null or last_verified_at<now()-interval ''7 days'') and not api_private.event_date_reviewed_unconfirmed(date_status,field_provenance,start_date)'),
  -- The photo finders skip a site whose pictures we have no permission for.
  ('public.org_imagery_candidates(integer)',
   'and (o.images is null or cardinality(o.images) = 0)',
   'and (o.images is null or cardinality(o.images) = 0) and not api_private.image_rights_missing(''organization'',o.id,o.website)'),
  ('public.venue_imagery_candidates(text,integer)',
   'and (v.images is null or cardinality(v.images) = 0)',
   'and (v.images is null or cardinality(v.images) = 0) and (p_tier<>''website'' or not api_private.image_rights_missing(''venue'',v.id,v.website))')
 ) x(fn,anchor,replacement) loop
  v_src:=pg_get_functiondef(p.fn::regprocedure);
  if position(p.replacement in v_src)>0 then continue;end if;
  if (length(v_src)-length(replace(v_src,p.anchor,'')))/length(p.anchor)<>1 then
   raise exception 'Anchor not found exactly once in %',p.fn;end if;
  execute replace(v_src,p.anchor,p.replacement);
  if position(p.replacement in pg_get_functiondef(p.fn::regprocedure))=0 then raise exception 'Patch missing in %',p.fn;end if;
 end loop;
end $patch$;
