-- Match the source contracts in event_publisher_copy_identity and
-- event_recurring_publisher_copy before performing expensive provenance checks.
create or replace function api_private.reconcile_publisher_event_copy(p_batch integer default 200,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare r record;after_row jsonb;n integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return '{"publisher_copy_skipped":"paused"}';end if;
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution'))
 then return '{"publisher_copy_skipped":"already_running"}';end if;
 for r in select i.* from public.event_quality_issues i join public.events e on e.id=i.event_id
  where i.status='open' and i.detector='event-quality-scan' and i.issue_code='DESCRIPTION_REUSED'
   and i.reviewed_by is null and i.reviewed_at is null and i.resolution is null and not coalesce(i.evidence,'{}') ?| array['manual_hold','manual_review_required']
   and e.data_source in ('ticketmaster','siegessaeule','haz-ch','milchjugend','lgbtnetwork','ticketcorner')
   and api_private.event_description_reuse_expected(e.id)
  order by i.id limit greatest(0,least(coalesce(p_batch,0),200)) for update of i,e skip locked
 loop
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.event_quality_issues i set status='resolved',resolved_at=now(),
   resolution='auto-publisher-copy:v1 '||jsonb_build_object(
    'reason','Expected shared publisher copy across independently dated occurrences; event content and schedule unchanged',
    'publisher_series',api_private.event_publisher_copy_identity(r.event_id),'human_reviewed',false,
    'publisher_occurrences',api_private.event_recurring_publisher_copy(r.event_id),
    'sources',(select jsonb_agg(jsonb_build_object('id',s.id,'url',coalesce(s.source_url,s.payload#>>'{raw,url}'),'payload_hash',s.payload_hash))
     from public.event_sources s join public.events e on e.id=s.event_id
     where e.id=r.event_id and s.source_slug=e.data_source and s.source_entity_id=e.external_id))::text
   where i.id=r.id and api_private.event_description_reuse_expected(r.event_id)
   and not exists(select 1 from public.event_quality_findings(r.event_id) f where f.issue_code='DESCRIPTION_REUSED')
   returning to_jsonb(i) into after_row;
  if after_row is null then n:=n-1;continue;end if;
  update public.event_quality_current set open_issue_codes=array_remove(open_issue_codes,'DESCRIPTION_REUSED'),
   issue_codes=array_remove(issue_codes,'DESCRIPTION_REUSED') where event_id=r.event_id;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event_quality_issue',r.id,'publisher_occurrence_description_reuse',to_jsonb(r),after_row);
 end loop;
 return jsonb_build_object('publisher_description_findings',n);
end $function$;
