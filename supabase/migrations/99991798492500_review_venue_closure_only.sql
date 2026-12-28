-- One sourced, explicitly confirmed permanent closure for an existing public
-- standalone venue. No organisation save, geography decision or batch action.
create or replace function api_private.review_venue_closure_eligible(p_venue uuid,p_review uuid)
returns boolean language sql stable set search_path='' as $fn$
 select exists(select 1 from public.venues v join public.review_queue q on q.entity_id=v.id
 where v.id=p_venue and q.id=p_review and q.entity_type='venue' and q.review_type='city_link_conflict'
 and q.status in('pending','open','pending_review','review') and q.details->'restricted'='false'::jsonb
 and q.details->'hard_blocker'='true'::jsonb and nullif(q.details->>'evidence','') is not null
 and not(q.details ?| array['member_ids','member_count','mapping_source'])
 and v.organization_id is null and v.duplicate_of_id is null and v.review_status='approved'
 and v.seo_indexable and not v.safety_gated and not v.gated_location_private and v.category is distinct from 'cruising'
 and v.closure_status in('open','unknown') and v.closed_at is null and v.closed_on is null
 and v.closed_on_precision is null and nullif(btrim(v.closure_source),'') is null
 and not exists(select 1 from public.organizations o where o.primary_venue_id=v.id)
 and not exists(select 1 from public.entity_review_queue r where r.entity_type='venue' and r.entity_id=v.id and r.field='closure_status' and r.status='open')
 and not exists(select 1 from public.events e where (e.venue_id=v.id or e.organizer_id=v.id)
   and e.duplicate_of_id is null and e.status is distinct from 'cancelled'
   and (coalesce(e.end_date,e.start_date) is null or greatest(e.end_date,e.start_date)>=now()-interval '1 day')));
$fn$;
revoke all on function api_private.review_venue_closure_eligible(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.get_review_venue_closure_only_context(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q public.review_queue;v public.venues;
begin
 if auth.uid() is null or not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
   raise exception 'Admin account required' using errcode='42501'; end if;
 select * into q from public.review_queue where id=p_review_id;
 if not found or not api_private.review_venue_closure_eligible(q.entity_id,q.id) then return null; end if;
 select * into strict v from public.venues where id=q.entity_id;
 return jsonb_build_object('venue_id',v.id,'name',v.name,'address',v.address,'city',v.city,'postal_code',v.postal_code,
 'country',v.country,'closure_status',v.closure_status,'updated_at',v.updated_at,'evidence',q.details->>'evidence',
 'snapshot',md5(to_jsonb(v)::text));
end;
$fn$;
revoke all on function public.get_review_venue_closure_only_context(uuid) from public,anon;
grant execute on function public.get_review_venue_closure_only_context(uuid) to authenticated;

create or replace function public.save_review_venue_closure_only(p_review_id uuid,p_venue_id uuid,p_expected_evidence text,
 p_expected_updated_at timestamptz,p_expected_snapshot text,p_source_url text,p_source_note text,
 p_closed_on date,p_closed_on_precision text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q public.review_queue;v public.venues;a public.venues; date_limit date;
begin
 if auth.uid() is null or not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
   raise exception 'Admin account required' using errcode='42501'; end if;
 if p_confirmed is distinct from true or coalesce(p_source_url,'') !~ '^https://[^[:space:]/@]+(/[^[:space:]]*)?$'
  or length(p_source_url)>2048 or length(btrim(coalesce(p_source_note,'')))<20 or length(p_source_note)>2000 then
   raise exception 'Confirm permanent closure at this exact premises and provide the source URL and supporting evidence'; end if;
 if (p_closed_on is null)<>(p_closed_on_precision is null) or (p_closed_on is not null and
    (p_closed_on>current_date or p_closed_on<date '1800-01-01' or p_closed_on_precision not in('day','month','year')
     or (p_closed_on_precision='month' and extract(day from p_closed_on)<>1)
     or (p_closed_on_precision='year' and (extract(day from p_closed_on)<>1 or extract(month from p_closed_on)<>1)))) then
   raise exception 'Use an evidenced past date, month or year; otherwise leave it unknown'; end if;
 select * into q from public.review_queue where id=p_review_id for update;
 if not found or q.entity_id is distinct from p_venue_id or p_expected_evidence is null
   or q.details->>'evidence' is distinct from p_expected_evidence then
   raise exception 'Review changed or unavailable' using errcode='PT409'; end if;
 select * into v from public.venues where id=p_venue_id for update;
 if not found or p_expected_updated_at is null or v.updated_at is distinct from p_expected_updated_at
   or p_expected_snapshot is distinct from md5(to_jsonb(v)::text) then
   raise exception 'Venue changed. Reload before saving.' using errcode='PT409'; end if;
 -- Existing related event rows cannot concurrently change their dates/status;
 -- the locked venue also guards new foreign-key references until commit.
 perform 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id order by e.id for update;
 if not api_private.review_venue_closure_eligible(v.id,q.id) then
   raise exception 'Venue is no longer eligible, or has a current/future event, organisation, or protected review' using errcode='PT409'; end if;
 date_limit:=case p_closed_on_precision when 'day' then p_closed_on+1
   when 'month' then (p_closed_on+interval '1 month')::date when 'year' then (p_closed_on+interval '1 year')::date end;
 if date_limit is not null and exists(select 1 from public.events e where (e.venue_id=v.id or e.organizer_id=v.id)
   and e.duplicate_of_id is null and e.status is distinct from 'cancelled' and e.start_date::date>=date_limit) then
   raise exception 'A recorded event contradicts the stated closure date' using errcode='PT409'; end if;
 update public.venues set closure_status='permanently_closed',closure_source=p_source_url,
   closed_on=p_closed_on,closed_on_precision=p_closed_on_precision,updated_at=now()
 where id=v.id returning * into a;
 -- No other venue metadata may be changed by this action or a side-effecting trigger.
 if a.closure_status is distinct from 'permanently_closed' or a.closed_at is null or a.seo_indexable is distinct from false
   or a.closure_source is distinct from p_source_url or a.closed_on is distinct from p_closed_on
   or a.closed_on_precision is distinct from p_closed_on_precision
   or (to_jsonb(a)-array['closure_status','closure_source','closed_on','closed_on_precision','closed_at','seo_indexable','updated_at'])
      is distinct from (to_jsonb(v)-array['closure_status','closure_source','closed_on','closed_on_precision','closed_at','seo_indexable','updated_at']) then
   raise exception 'Unexpected venue change; no closure was saved' using errcode='PT409'; end if;
 insert into public.entity_review_queue(entity_type,entity_id,field,proposed_value,citations,model,status,reviewer_id,reviewed_at,reviewer_note)
 values('venue',v.id,'closure_status',jsonb_build_object('value','permanently_closed'),
   jsonb_build_array(jsonb_build_object('url',p_source_url,'note',p_source_note)),
   'staff-closure-only','approved',auth.uid(),now(),p_source_note);
 insert into public.venue_closed_audit(venue_id,closed_at,reason,detail)
 values(v.id,a.closed_at,'staff_reviewed_permanent_closure',jsonb_build_object('source_url',p_source_url,'source_note',p_source_note,
   'reviewer',auth.uid(),'review_id',q.id,'review_evidence',p_expected_evidence,'previous_status',v.closure_status,
   'closed_on',p_closed_on,'closed_on_precision',p_closed_on_precision));
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('venue',v.id,'review_venue_closure_only:v1',jsonb_build_object('closure_status',v.closure_status,'closed_at',v.closed_at,'seo_indexable',v.seo_indexable),
   jsonb_build_object('closure_status',a.closure_status,'closed_at',a.closed_at,'seo_indexable',a.seo_indexable,
   'closed_on',a.closed_on,'closed_on_precision',a.closed_on_precision,'review_id',q.id,'reviewer',auth.uid(),
   'source_url',p_source_url,'source_note',p_source_note));
 return jsonb_build_object('venue_id',a.id,'closure_status',a.closure_status,'closed_at',a.closed_at,'updated_at',a.updated_at);
end;
$fn$;
revoke all on function public.save_review_venue_closure_only(uuid,uuid,text,timestamptz,text,text,text,date,text,boolean) from public,anon;
grant execute on function public.save_review_venue_closure_only(uuid,uuid,text,timestamptz,text,text,text,date,text,boolean) to authenticated;
