-- Native quality decisions also govern the venue-link review producer.
create or replace function api_private.event_has_accepted_location_review(p_event_id uuid)
returns boolean language sql stable security definer set search_path to 'public','pg_temp'
as $$
 select exists (
  select 1 from public.events e
  join public.event_quality_issues i on i.event_id=e.id
  where e.id=p_event_id and e.venue_id is null
   and i.issue_code='NAMED_VENUE_UNLINKED' and i.status='accepted'
   and i.reviewed_at is not null and nullif(btrim(i.resolution),'') is not null
   and i.evidence_hash=md5(jsonb_build_object('venue_name',e.venue_name,'city_id',e.city_id)::text)
   and not (coalesce(i.evidence,'{}'::jsonb) ?| array[
    'manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution'])
   and coalesce(i.evidence->>'hard_blocker','false')<>'true'
   and not exists (
    select 1 from public.event_quality_issues conflicting
    where conflicting.event_id=e.id and conflicting.issue_code='NAMED_VENUE_UNLINKED'
     and conflicting.status='open'
   )
 );
$$;
revoke all on function api_private.event_has_accepted_location_review(uuid) from public,anon,authenticated;
grant execute on function api_private.event_has_accepted_location_review(uuid) to service_role;

-- Compare location evidence, excluding unrelated enrichment and refresh metadata.
create or replace function api_private.event_location_review_provenance(p_provenance jsonb)
returns jsonb language sql immutable set search_path to ''
as $$
 select coalesce(jsonb_object_agg(key,case when jsonb_typeof(value)='object'
  then value-array['at','by','updated_at','checked_at','reviewed_at','assessed_at'] else value end),'{}'::jsonb)
 from jsonb_each(case when jsonb_typeof(p_provenance)='object' then p_provenance else '{}'::jsonb end)
 where key=any(array['venue_name','venue_id','address','city_id','country_id','latitude','longitude',
  'venue_scope','location','source','data_source','external_id','website','ticket_url']);
$$;
revoke all on function api_private.event_location_review_provenance(jsonb) from public,anon,authenticated;

-- Legacy evidence hashes cover venue/city only. Retire decisions when wider
-- location/source context changes, retaining original evidence and review notes.
create or replace function api_private.invalidate_changed_event_location_review()
returns trigger language plpgsql security definer set search_path to 'public','pg_temp'
as $$
begin
 if row(new.title,new.description,new.address,new.venue_name,new.venue_id,new.city_id,new.country_id,
        new.latitude,new.longitude,new.start_date,new.end_date,new.data_source,new.external_id,
        new.website,new.ticket_url,api_private.event_location_review_provenance(new.field_provenance))
  is distinct from
    row(old.title,old.description,old.address,old.venue_name,old.venue_id,old.city_id,old.country_id,
        old.latitude,old.longitude,old.start_date,old.end_date,old.data_source,old.external_id,
        old.website,old.ticket_url,api_private.event_location_review_provenance(old.field_provenance))
 then
  update public.event_quality_issues set status='resolved',resolved_at=now()
  where event_id=new.id and issue_code='NAMED_VENUE_UNLINKED' and status='accepted';
 end if;
 return new;
end;
$$;
revoke all on function api_private.invalidate_changed_event_location_review() from public,anon,authenticated;
drop trigger if exists invalidate_changed_event_location_review on public.events;
create trigger invalidate_changed_event_location_review after update on public.events
for each row execute function api_private.invalidate_changed_event_location_review();

-- A source refresh can change evidence without changing the projected event.
create or replace function api_private.invalidate_changed_event_source_location_review()
returns trigger language plpgsql security definer set search_path to 'public','pg_temp'
as $$
begin
 if tg_op='UPDATE' then
  if row(new.event_id,new.source_slug,new.source_entity_id,new.payload_hash,new.is_primary)
   is not distinct from row(old.event_id,old.source_slug,old.source_entity_id,old.payload_hash,old.is_primary)
  then return new;end if;
 end if;
 if tg_op<>'INSERT' then
  if old.is_primary then
   update public.event_quality_issues set status='resolved',resolved_at=now()
   where event_id=old.event_id and issue_code='NAMED_VENUE_UNLINKED' and status='accepted';
  end if;
 end if;
 if tg_op<>'DELETE' then
  if new.is_primary then
   update public.event_quality_issues set status='resolved',resolved_at=now()
   where event_id=new.event_id and issue_code='NAMED_VENUE_UNLINKED' and status='accepted';
  end if;
  return new;
 end if;
 return old;
end;
$$;
revoke all on function api_private.invalidate_changed_event_source_location_review() from public,anon,authenticated;
drop trigger if exists invalidate_changed_event_source_location_review on public.event_sources;
create trigger invalidate_changed_event_source_location_review after insert or update or delete on public.event_sources
for each row execute function api_private.invalidate_changed_event_source_location_review();

do $patch$
declare
 definition text:=pg_get_functiondef('public.reconcile_event_venue_link_reviews()'::regprocedure);
 anchor text:='  get diagnostics v_resolved = row_count;';
 addition text:=$addition$
  update public.review_queue r
  set status='resolved',resolved_at=now(),details=coalesce(r.details,'{}'::jsonb)||
   jsonb_build_object('resolution','accepted_location_evidence_unchanged','resolved_automatically',true)
  where r.entity_type='event' and r.review_type='venue_link_candidate' and r.status='pending'
   and r.resolved_by is null and r.resolved_at is null
   and r.details->>'source'='venue_quality_v2'
   and not (coalesce(r.details,'{}'::jsonb) ?| array[
    'manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'])
   and coalesce(r.details->>'hard_blocker','false')<>'true'
   and api_private.event_has_accepted_location_review(r.entity_id);
  get diagnostics v_rows = row_count;
  v_resolved:=v_resolved+v_rows;
$addition$;
 skip_anchor text:='IF api_private.event_source_lists_multiple_venues(v_event.id,';
 skip_replacement text:='IF api_private.event_has_accepted_location_review(v_event.id)
   OR api_private.event_source_lists_multiple_venues(v_event.id,';
begin
 if position('accepted_location_evidence_unchanged' in definition)>0
  and position(skip_replacement in definition)>0 then return;end if;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
  or (length(definition)-length(replace(definition,skip_anchor,'')))/length(skip_anchor)<>1
 then raise exception 'Venue link review producer changed; inspect before patching';end if;
 execute replace(replace(definition,anchor,anchor||addition),skip_anchor,skip_replacement);
end $patch$;
