-- Two explicitly identified historical SIEGESSÄULE occurrence merges only.
-- The Aug 1 2026 merge core counted six reparented relations but did not yet
-- move programme children or record moved IDs. Exact old counts, immutable
-- source receipts, matching redirect creation timestamp and independently
-- corroborated organizer schedules permit a reviewed exact reversal.
-- Do not use force-unmerge. No production data rows are changed by migration.
create table if not exists api_private.legacy_theatre_occurrence_restorations (
 audit_id uuid primary key, drop_id uuid not null, keep_id uuid not null,
 source_id uuid not null unique, source_payload_hash text not null,
 review_fingerprint text not null, official_source_url text not null,
 official_occurrence text not null, reviewer_note text not null,
 original_ticket_url text not null, original_redirect jsonb not null,
 reviewer_id uuid not null, dedup_review_id uuid not null,
 restored_at timestamptz not null default clock_timestamp()
);
alter table api_private.legacy_theatre_occurrence_restorations enable row level security;
revoke all on api_private.legacy_theatre_occurrence_restorations from public,anon,authenticated,service_role;

-- Reviewed manifest, not an arbitrary repair endpoint. No December 31 or
-- January 1 schedule, other provider, unknown receipt or generic override.
create or replace function api_private.legacy_theatre_restore_manifest(p_drop_id uuid)
returns table(audit_id uuid,drop_id uuid,keep_id uuid,source_id uuid,payload_hash text,
 source_entity_id text,drop_slug text,title text,venue_id uuid,event_type text,local_start text,official_url text)
language sql immutable set search_path='' as $fn$
 select * from (values
 ('c9b49d20-7518-4276-bf33-31d2db3bec0e'::uuid,'e921c090-6f88-41c3-89b5-4375128732c4'::uuid,'626f44e9-7774-4623-9774-0b3f604fcaf1'::uuid,
 'cd49b32f-8628-4e0d-9464-c35782668c01'::uuid,'a83ee9925857231da57a8d283ea9699ebb0eb237ad1232140d342172196c4e7f',
 'kultur/revue-disco/2027-01-02/20:00','revue-disco-128','Revue: Disco','c03253d3-77fa-449f-9a2e-027c9456dc47'::uuid,'comedy','2027-01-02 20:00','https://wintergarten-berlin.de/spielplan/'),
 ('5a4cf5ac-dfb6-442e-ad05-4e1ded404bcb'::uuid,'fa23e830-1ff2-4752-817b-fe818b27b4ac'::uuid,'50db3418-8cd5-44f8-9bb3-e51320a22eda'::uuid,
 '5a5ad78f-17b5-4ac5-90cd-9133010b16bd'::uuid,'c4de272b0e97e858608f7f8980ed5645c741bd6e2f23733fb86cff2aa5e332dc',
 'kultur/linie-1-23/2027-01-02/19:30','theater-linie-1-20','Theater: „Linie 1”','398077c8-37e0-41e6-a7af-f18e216552b1'::uuid,'theater','2027-01-02 19:30','https://www.grips-theater.de/de/spielplan/linie-1/3354')
 ) x(audit_id,drop_id,keep_id,source_id,payload_hash,source_entity_id,drop_slug,title,venue_id,event_type,local_start,official_url)
 where x.drop_id=p_drop_id
$fn$;
revoke all on function api_private.legacy_theatre_restore_manifest(uuid) from public,anon,authenticated,service_role;

-- One checked read used by preview and by the locked execution. No protected
-- record data is returned unless every affirmative public-source gate passes.
create or replace function api_private.review_legacy_theatre_restore_preview(p_drop_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare m record;a public.entity_merge_audit;d public.events;k public.events;s public.event_sources;
 own public.event_sources;r public.event_slug_redirects;v public.venues;source_url text;receipt_start timestamptz;fingerprint text;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles u where u.user_id=auth.uid() and u.role='admin') then raise exception 'Signed-in administrator required' using errcode='42501';end if;
 perform api_private.assert_merge_admin();
 select * into m from api_private.legacy_theatre_restore_manifest(p_drop_id);
 if not found then return jsonb_build_object('eligible',false,'reason','not_in_reviewed_manifest');end if;
 select * into a from public.entity_merge_audit where id=m.audit_id;
 if not found or a.entity_type is distinct from 'event' or a.keep_id is distinct from m.keep_id or a.drop_id is distinct from m.drop_id
  or a.undone_at is not null or a.created_at<'2026-08-01T00:00:00Z' or a.created_at>='2026-08-26T00:00:00Z'
  or a.details is distinct from '{}'::jsonb or a.reparented is distinct from '{"guide_picks":0,"trip_places":0,"dup_children":0,"event_sources":1,"event_attendees":0,"event_occurrences":0}'::jsonb
  or exists(select 1 from api_private.legacy_theatre_occurrence_restorations h where h.audit_id=m.audit_id or h.source_id=m.source_id)
  or exists(select 1 from public.entity_merge_audit x where x.entity_type='event' and x.id<>a.id and x.undone_at is null and (x.drop_id=m.drop_id or x.keep_id=m.drop_id))
 then return jsonb_build_object('eligible',false,'reason','legacy_audit_changed_or_ambiguous');end if;

 select * into d from public.events where id=m.drop_id;select * into k from public.events where id=m.keep_id;
 if d.id is null or k.id is null or d.duplicate_of_id is distinct from k.id or k.duplicate_of_id is not null
  or d.slug is distinct from m.drop_slug or d.title is distinct from m.title or k.title is distinct from m.title
  or d.event_type is distinct from m.event_type or k.event_type is distinct from m.event_type
  or d.data_source is distinct from 'siegessaeule' or k.data_source is distinct from 'siegessaeule'
  or d.external_id is distinct from m.source_entity_id or k.external_id is null or k.external_id=d.external_id
  or d.timezone is distinct from 'Europe/Berlin' or k.timezone is distinct from 'Europe/Berlin'
  or to_char(d.start_date at time zone 'Europe/Berlin','YYYY-MM-DD HH24:MI') is distinct from m.local_start
  or extract(second from d.start_date)<>0 or d.start_date<=now() or k.start_date is null
  or (d.start_date at time zone 'Europe/Berlin')::date=(k.start_date at time zone 'Europe/Berlin')::date
  or d.date_status is distinct from 'confirmed' or k.date_status is distinct from 'confirmed'
  or d.country is distinct from 'DE' or k.country is distinct from 'DE' or d.city is distinct from 'Berlin' or k.city is distinct from 'Berlin'
  or d.city_id is distinct from '5761c6c4-3ed6-4429-832b-025e508db544'::uuid or d.country_id is distinct from 'fd9997de-bf8f-49a5-a641-9240a39541ff'::uuid
  or d.city_id is distinct from k.city_id or d.country_id is distinct from k.country_id
  or d.venue_id is distinct from m.venue_id or k.venue_id is distinct from m.venue_id
  or d.parent_event_id is not null or k.parent_event_id is not null or d.festival_id is not null or k.festival_id is not null
  or d.series_key is not null or d.is_recurring is distinct from false
  or d.is_public is distinct from true or k.is_public is distinct from true
  or d.safety_gated is distinct from false or k.safety_gated is distinct from false
  or d.gated_location_private is distinct from false or k.gated_location_private is distinct from false
  or (d.sensitivity_flags is not null and d.sensitivity_flags not in('{}'::jsonb,'[]'::jsonb,'null'::jsonb))
  or (k.sensitivity_flags is not null and k.sensitivity_flags not in('{}'::jsonb,'[]'::jsonb,'null'::jsonb))
  or d.review_status is distinct from 'approved' or k.review_status is distinct from 'approved'
  or d.seo_indexable is distinct from true or k.seo_indexable is distinct from true
  or d.status is distinct from 'active' or k.status is distinct from 'active'
 then return jsonb_build_object('eligible',false,'reason','event_identity_or_public_safety_changed');end if;
 select * into v from public.venues where id=m.venue_id;
 if not found or v.duplicate_of_id is not null or v.name is distinct from d.venue_name
  or k.venue_name is distinct from d.venue_name or v.city_id is distinct from d.city_id or v.country_id is distinct from d.country_id
  or v.category is distinct from 'theater' or v.review_status is distinct from 'approved' or v.seo_indexable is distinct from true
  or v.safety_gated is distinct from false or v.gated_location_private is distinct from false
  or v.closure_status is distinct from 'open' or v.closed_at is not null or v.closed_on is not null
  or public.venue_is_safety_gated(v.country_id,v.city_id,v.category,v.sensitivity_flags) is distinct from false
  or public.is_private_host_listing(v.booking_url,v.website) is distinct from false
 then return jsonb_build_object('eligible',false,'reason','venue_safety_or_identity_changed');end if;
 source_url:='https://www.siegessaeule.de/termine/'||m.source_entity_id||'/';
 select * into s from public.event_sources where id=m.source_id;
 if not found or s.event_id is distinct from k.id or s.source_slug is distinct from 'siegessaeule'
  or s.source_entity_id is distinct from m.source_entity_id or s.source_url is distinct from source_url
  or d.ticket_url is distinct from source_url or s.payload_hash is distinct from m.payload_hash
  or encode(sha256(convert_to(s.payload::text,'UTF8')),'hex') is distinct from s.payload_hash
  or s.first_seen_at is null or s.last_seen_at is null or s.first_seen_at>a.created_at or s.last_seen_at>a.created_at
  or s.payload#>>'{raw,url}' is distinct from source_url or s.payload#>>'{normalized,metadata,url}' is distinct from source_url
  or s.payload#>>'{normalized,sourceId}' is distinct from m.source_entity_id or s.payload#>>'{normalized,title}' is distinct from d.title
  or s.payload#>>'{normalized,venue_name}' is distinct from d.venue_name or s.payload#>>'{normalized,location,city}' is distinct from d.city
  or s.payload#>>'{normalized,location,country}' is distinct from d.country or s.payload#>>'{normalized,location,timezone}' is distinct from 'Europe/Berlin'
  or s.payload#>>'{normalized,ticket_url}' is not null
  or not coalesce(pg_input_is_valid(s.payload#>>'{normalized,start_date}','timestamptz'),false)
 then return jsonb_build_object('eligible',false,'reason','exact_original_receipt_changed');end if;
 receipt_start:=(s.payload#>>'{normalized,start_date}')::timestamptz;
 if receipt_start is distinct from d.start_date then return jsonb_build_object('eligible',false,'reason','receipt_date_conflicts');end if;
 select * into own from public.event_sources z where z.event_id=k.id and z.source_slug='siegessaeule'
   and z.source_entity_id=k.external_id and z.source_url='https://www.siegessaeule.de/termine/'||k.external_id||'/';
 if not found or own.id=s.id or own.payload_hash is distinct from encode(sha256(convert_to(own.payload::text,'UTF8')),'hex')
  or own.payload#>>'{normalized,title}' is distinct from k.title or own.payload#>>'{normalized,venue_name}' is distinct from k.venue_name
  or not coalesce(pg_input_is_valid(own.payload#>>'{normalized,start_date}','timestamptz'),false)
  or exists(select 1 from public.event_sources z where z.event_id=d.id)
 then return jsonb_build_object('eligible',false,'reason','source_attribution_ambiguous');end if;
 if (own.payload#>>'{normalized,start_date}')::timestamptz is distinct from k.start_date then return jsonb_build_object('eligible',false,'reason','keep_receipt_date_conflicts');end if;
 select * into r from public.event_slug_redirects where old_slug=m.drop_slug;
 if not found or r.event_id is distinct from k.id or r.created_at is distinct from a.created_at
 then return jsonb_build_object('eligible',false,'reason','redirect_history_ambiguous');end if;
 if exists(select 1 from public.events x where x.parent_event_id in(d.id,k.id) or x.duplicate_of_id=d.id
  or (x.id<>d.id and x.duplicate_of_id is null and x.venue_id=d.venue_id and x.start_date=d.start_date and lower(x.title)=lower(d.title)))
  or exists(select 1 from public.event_attendees x where x.event_id in(d.id,k.id))
  or exists(select 1 from public.event_occurrences x where x.master_event_id in(d.id,k.id))
  or exists(select 1 from public.trip_places x where x.event_id in(d.id,k.id))
  or exists(select 1 from public.guide_picks x where x.entity_type='event' and x.entity_id in(d.id,k.id))
  or exists(select 1 from public.event_favorites x where x.event_id in(d.id,k.id))
  or exists(select 1 from public.travel_meet_plans x where x.event_id in(d.id,k.id))
  or exists(select 1 from public.event_dates x where x.event_id in(d.id,k.id))
  or exists(select 1 from public.event_quality_issues x where x.event_id in(d.id,k.id) and x.status in('open','accepted'))
  or exists(select 1 from public.dedup_review_queue q where q.entity_type='event'
   and least(q.keep_id,q.drop_id)=least(k.id,d.id) and greatest(q.keep_id,q.drop_id)=greatest(k.id,d.id))
 then return jsonb_build_object('eligible',false,'reason','additional_dependencies_or_pair_decision');end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(to_jsonb(a),to_jsonb(d),to_jsonb(k),to_jsonb(s),to_jsonb(own),to_jsonb(r),to_jsonb(v))::text,'UTF8')),'hex');
 return jsonb_build_object('eligible',true,'fingerprint',fingerprint,'audit_id',a.id,'source_id',s.id,
  'drop_id',d.id,'keep_id',k.id,'title',d.title,'venue',d.venue_name,'local_start',m.local_start,
  'keep_local_start',to_char(k.start_date at time zone 'Europe/Berlin','YYYY-MM-DD HH24:MI'),
  'source_url',source_url,'official_url',m.official_url,'source_payload_hash',s.payload_hash,
  'drop_slug',d.slug,'keep_slug',k.slug,'ticket_will_be_cleared',true);
end;$fn$;
revoke all on function api_private.review_legacy_theatre_restore_preview(uuid) from public,anon,service_role;
grant execute on function api_private.review_legacy_theatre_restore_preview(uuid) to authenticated;
create or replace function public.review_legacy_theatre_restore_preview(p_drop_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select api_private.review_legacy_theatre_restore_preview(p_drop_id)
$fn$;
revoke all on function public.review_legacy_theatre_restore_preview(uuid) from public,anon,service_role;
grant execute on function public.review_legacy_theatre_restore_preview(uuid) to authenticated;

-- No forced unmerge, generic source reassignment or arbitrary patch. Review
-- two linked source facts with explicit checkbox and exact snapshot revision.
create or replace function api_private.review_legacy_theatre_restore(p_drop_id uuid,p_source_id uuid,p_fingerprint text,
 p_official_url text,p_local_start text,p_note text,p_confirm boolean,p_clear_publisher_ticket boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare m record;preview jsonb;before_drop jsonb;after_drop jsonb;before_source jsonb;after_source jsonb;
 before_redirect jsonb;before_keep jsonb;pair_id uuid;n int;actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.user_roles u where u.user_id=actor and u.role='admin') then raise exception 'Signed-in administrator required' using errcode='42501';end if;
 perform api_private.assert_merge_admin();
 if p_confirm is distinct from true or p_clear_publisher_ticket is distinct from true or length(btrim(coalesce(p_note,''))) not between 20 and 1000
 then raise exception 'Explicit current organizer proof and publisher ticket clearing confirmation required' using errcode='22023';end if;
 select * into m from api_private.legacy_theatre_restore_manifest(p_drop_id);
 if not found or p_source_id is distinct from m.source_id or p_official_url is distinct from m.official_url or p_local_start is distinct from m.local_start
 then raise exception 'Source or occurrence outside reviewed manifest' using errcode='22023';end if;
 -- Match normal importer source/place advisory locks, then lock durable rows.
 perform api_private.lock_content_identity('event',jsonb_build_object('data_source','siegessaeule','external_id',m.source_entity_id,
  'city_id','5761c6c4-3ed6-4429-832b-025e508db544','start_date',(m.local_start::timestamp at time zone 'Europe/Berlin')));
 perform 1 from public.entity_merge_audit where id=m.audit_id for update;
 perform 1 from public.events where id in(m.drop_id,m.keep_id) order by id for update;
 perform 1 from public.venues where id=m.venue_id for share;
 perform 1 from public.event_sources where event_id in(m.drop_id,m.keep_id) order by id for update;
 perform 1 from public.event_slug_redirects where old_slug=m.drop_slug for update;
 preview:=api_private.review_legacy_theatre_restore_preview(p_drop_id);
 if preview->>'eligible' is distinct from 'true' or preview->>'fingerprint' is distinct from p_fingerprint
 then raise exception 'Restoration evidence changed; reopen preview' using errcode='PT409';end if;
 select to_jsonb(e) into before_drop from public.events e where id=m.drop_id;
 select to_jsonb(e) into before_keep from public.events e where id=m.keep_id;
 select to_jsonb(s) into before_source from public.event_sources s where id=m.source_id;
 select to_jsonb(r) into before_redirect from public.event_slug_redirects r where old_slug=m.drop_slug;
 delete from public.event_slug_redirects where old_slug=m.drop_slug and event_id=m.keep_id and created_at=(before_redirect->>'created_at')::timestamptz;
 get diagnostics n=row_count;if n<>1 then raise exception 'Redirect changed';end if;
 update public.events set duplicate_of_id=null,ticket_url=null,updated_at=clock_timestamp()
 where id=m.drop_id and duplicate_of_id=m.keep_id and ticket_url=preview->>'source_url';
 get diagnostics n=row_count;if n<>1 then raise exception 'Drop event changed';end if;
 update public.event_sources set event_id=m.drop_id where id=m.source_id and event_id=m.keep_id and payload_hash=m.payload_hash;
 get diagnostics n=row_count;if n<>1 then raise exception 'Source receipt changed';end if;
 select to_jsonb(e) into after_drop from public.events e where id=m.drop_id;
 select to_jsonb(s) into after_source from public.event_sources s where id=m.source_id;
 if after_drop->>'duplicate_of_id' is not null or after_drop->>'ticket_url' is not null
  or (after_drop-ARRAY['duplicate_of_id','ticket_url','updated_at']) is distinct from (before_drop-ARRAY['duplicate_of_id','ticket_url','updated_at'])
  or (select to_jsonb(e) from public.events e where id=m.keep_id) is distinct from before_keep
  or after_source->>'event_id' is distinct from m.drop_id::text or after_source-'event_id' is distinct from before_source-'event_id'
  or exists(select 1 from public.event_slug_redirects where old_slug=m.drop_slug)
  or exists(select 1 from public.event_quality_findings(m.drop_id) f where f.severity='critical')
 then raise exception 'Restoration postcondition failed; no changes saved';end if;
 -- The native evidence trigger records this explicit human distinct decision;
 -- future automatic dedup scans must not re-merge this particular pair.
 insert into public.dedup_review_queue(entity_type,keep_id,drop_id,confidence,reason,source,status,reviewer_id,reviewer_note,reviewed_at,decision_kind)
 values('event',m.keep_id,m.drop_id,0,'separate_confirmed_occurrence','staff-legacy-theatre-restoration','rejected',actor,
   'human-distinct: exact organizer occurrence; '||p_official_url||' ; '||btrim(p_note),clock_timestamp(),'human_distinct') returning id into pair_id;
 if not exists(select 1 from public.dedup_review_queue q where q.id=pair_id and q.status='rejected' and q.decision_kind='human_distinct' and q.reviewer_id=actor)
 then raise exception 'Separate occurrence decision failed';end if;
 update public.entity_merge_audit set undone_at=clock_timestamp() where id=m.audit_id and undone_at is null;
 get diagnostics n=row_count;if n<>1 then raise exception 'Merge audit changed';end if;
 insert into api_private.legacy_theatre_occurrence_restorations(audit_id,drop_id,keep_id,source_id,source_payload_hash,review_fingerprint,
  official_source_url,official_occurrence,reviewer_note,original_ticket_url,original_redirect,reviewer_id,dedup_review_id)
 values(m.audit_id,m.drop_id,m.keep_id,m.source_id,m.payload_hash,p_fingerprint,p_official_url,p_local_start,btrim(p_note),
  preview->>'source_url',before_redirect,actor,pair_id);
 return jsonb_build_object('restored',true,'drop_id',m.drop_id,'keep_id',m.keep_id,'source_id',m.source_id,'dedup_review_id',pair_id);
end;$fn$;
revoke all on function api_private.review_legacy_theatre_restore(uuid,uuid,text,text,text,text,boolean,boolean) from public,anon,service_role;
grant execute on function api_private.review_legacy_theatre_restore(uuid,uuid,text,text,text,text,boolean,boolean) to authenticated;
create or replace function public.review_legacy_theatre_restore(p_drop_id uuid,p_source_id uuid,p_fingerprint text,
 p_official_url text,p_local_start text,p_note text,p_confirm boolean,p_clear_publisher_ticket boolean)
returns jsonb language sql security invoker set search_path='' as $fn$
 select api_private.review_legacy_theatre_restore(p_drop_id,p_source_id,p_fingerprint,p_official_url,p_local_start,p_note,p_confirm,p_clear_publisher_ticket)
$fn$;
revoke all on function public.review_legacy_theatre_restore(uuid,uuid,text,text,text,text,boolean,boolean) from public,anon,service_role;
grant execute on function public.review_legacy_theatre_restore(uuid,uuid,text,text,text,text,boolean,boolean) to authenticated;
