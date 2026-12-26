-- H2O Genève source repair, approved by site owner 2026-12-26.
-- Default preview; apply ONLY after the exact source guard PR #7280 is
-- deployed and its actual behavior verified. For the approved apply, insert:
--   set local matching.h2o_series_apply = 'true';
--   set local matching.h2o_source_guard_verified = 'true';
-- immediately after BEGIN in the operator session. No review status or human
-- actor is forged. This is a scoped catalogue repair, not a queue bulk approve.
-- Source: https://h2o-geneve.ch/#entrainements (2026-27 schedule, closures,
-- waitlist); https://360.ch/agenda/natation-avec-h2o-geneve-2-2/2027-03-12/
-- (malformed source duration). Exact approved fingerprints from read-only
-- production preview, 2026-12-26. If anything changes, stop and re-preview.
begin;
set local statement_timeout = '120s';
set local lock_timeout = '3s';
set local app.actor = 'system:h2o-geneve-source-repair:2026-12-26';

create temporary table _h2o_series_repair on commit drop as
with candidates as materialized (
  select e.id, e.status, e.liveness_status, (e.start_date at time zone 'Europe/Zurich')::date d,
    s.id source_row_id, s.source_entity_id, s.source_url, st.id staging_id,
    to_jsonb(e) old_event, md5(to_jsonb(s)::text) source_hash,
    md5(jsonb_build_array(st.raw_data,st.normalized_data)::text) staging_hash
  from public.events e
  join public.event_sources s on s.event_id=e.id and s.source_slug='agenda-360-ch'
  join public.ingestion_staging st on st.source_name='agenda-360-ch' and st.source_entity_id=s.source_entity_id
  where e.data_source='agenda-360-ch' and e.title='Natation avec H2O Genève'
    and e.venue_name='Piscine du Lignon' and e.timezone='Europe/Zurich'
    and e.duplicate_of_id is null and e.created_by is null and e.review_status='approved'
    and e.verification_status='unverified' and e.is_public and e.seo_indexable
    and not coalesce(e.safety_gated,false) and not coalesce(e.gated_location_private,false)
    and e.status in('active','unconfirmed') and e.end_date>e.start_date+interval '1 day'
    and s.source_url='https://360.ch/agenda/natation-avec-h2o-geneve-2-2/'||
      to_char((e.start_date at time zone 'Europe/Zurich')::date,'YYYY-MM-DD')||'/'
    and st.disposition='inserted' and st.raw_data->>'url'=s.source_url
    and st.raw_data->>'title'=e.title and st.raw_data->>'venueName'=e.venue_name
    and st.raw_data->>'start'=st.normalized_data->>'start_date'
    and st.raw_data->>'end'=st.normalized_data->>'end_date'
    and (st.raw_data->>'start')::timestamptz=e.start_date
    and (st.raw_data->>'end')::timestamptz=e.end_date
    and e.description='Coached swimming training sessions for all levels take place on Wednesday and Friday evenings, outside school holidays. Two free trial sessions are available. Contact H2O Genève by email at hello@h2o-geneve.ch to arrange a first date. Places are limited.'
    and not (coalesce(e.field_provenance,'{}')?|array['description','description_i18n','start_date','end_date',
      'status','liveness_status','date_status','is_public','seo_indexable','h2o_series_20261226'])
    and not exists(select 1 from public.event_sources s2 where s2.event_id=e.id and s2.id<>s.id)
    and not exists(select 1 from public.content_revisions cr where cr.source_table='events'
      and cr.source_id=e.id and cr.actor_kind='human' and cr.changed_fields&&array[
      'description','description_i18n','start_date','end_date','status','liveness_status','date_status','is_public','seo_indexable'])
    and not exists(select 1 from public.event_attendees x where x.event_id=e.id)
    and not exists(select 1 from public.travel_meet_plans x where x.event_id=e.id)
    and not exists(select 1 from public.trip_places x where x.event_id=e.id)
    and not exists(select 1 from public.event_occurrences x where x.master_event_id=e.id)
    and not exists(select 1 from public.events x where x.parent_event_id=e.id or x.duplicate_of_id=e.id)
    and extract(isodow from (e.start_date at time zone 'Europe/Zurich')::date) in (3,5)
  for update of e,s,st
)
select *,case
  when d > date '2027-07-02' then 'unannounced'
  when d between date '2026-12-24' and date '2027-01-10'
    or d between date '2027-02-15' and date '2027-02-21'
    or d between date '2027-03-26' and date '2027-04-09'
    or d=date '2027-05-07' then 'closed'
  when d between date '2026-08-19' and date '2027-07-02' then 'in_season'
  else 'out_of_scope'
end cohort
from candidates;

do $repair$
declare
  apply_mode boolean:=coalesce(nullif(current_setting('matching.h2o_series_apply',true),''),'false')::boolean;
  guard_verified boolean:=coalesce(nullif(current_setting('matching.h2o_source_guard_verified',true),''),'false')::boolean;
  updated int;
  expected jsonb:='{"closed":{"n":13,"fingerprint":"e3d6856c818983fe9ff368eea743b89a"},"in_season":{"n":43,"fingerprint":"b03e295987d3d5e7247a5661c6fbfbb4"},"unannounced":{"n":398,"fingerprint":"bc2d3f56bf12c051978adf95ed558212"}}'::jsonb;
  actual jsonb;
  source_ref constant text:='https://h2o-geneve.ch/#entrainements';
  actor constant text:='system:h2o-geneve-source-repair:2026-12-26';
  scheduled_copy constant text:='H2O Genève offers coached swimming for adults of all levels. Regular sessions at Piscine du Lignon run Wednesday and Friday, 20:45–21:45, outside the published holiday closures. The club is currently full. Interested swimmers should contact the club for its waiting list; a trial is possible when a place becomes available.';
  camp_copy constant text:='H2O Genève normally trains on Wednesday and Friday from 20:45 to 21:45. The club also lists a training camp from 28–30 May 2027; this regular pool session has not been individually confirmed. Check with the club before attending. The club is full and operates a waiting list.';
  closed_copy constant text:='No regular H2O Genève swimming session is scheduled on this date, according to the club’s published holiday closures for the 2026–27 season. Check the club’s website for the next training date. The club is full and operates a waiting list.';
  unannounced_copy constant text:='The published H2O Genève swimming calendar for 2026–27 ends on 2 July 2027. This later occurrence has not been announced by the club. Check the club’s website for a new season timetable and its waiting-list information.';
begin
  perform public.assert_admin_or_internal();
  if auth.uid() is not null then raise exception 'Internal operator repair only'; end if;
  select jsonb_object_agg(cohort,jsonb_build_object('n',n,'fingerprint',fingerprint)) into actual
  from (select cohort,count(*) n,md5(string_agg(id::text||':'||source_entity_id,',' order by id)) fingerprint
        from _h2o_series_repair group by 1) c;
  if actual is distinct from expected or
    (select count(distinct id) from _h2o_series_repair)<>454 then
    raise exception 'H2O scope changed; re-preview instead of applying. Actual: %', actual;
  end if;
  if not apply_mode then
    raise notice 'H2O dry-run only, verified exact cohorts: %',actual;
    return;
  end if;
  if not guard_verified then raise exception 'Verify deployed #7280 malformed source guard before applying'; end if;

  update public.events e set
    start_date=case when r.cohort='in_season'
      then (r.d+time '20:45') at time zone 'Europe/Zurich' else e.start_date end,
    end_date=case when r.cohort='in_season'
      then (r.d+time '21:45') at time zone 'Europe/Zurich' else null end,
    status=case when r.cohort='closed' then 'cancelled'
      when r.cohort='unannounced' or r.d=date '2027-05-28' then 'unconfirmed' else e.status end,
    liveness_status=case when r.cohort='closed' then 'cancelled'
      when r.cohort='unannounced' or r.d=date '2027-05-28' then 'unknown' else e.liveness_status end,
    is_public=case when r.cohort='unannounced' then false else e.is_public end,
    seo_indexable=case when r.cohort='unannounced' then false else e.seo_indexable end,
    description=case when r.cohort='closed' then closed_copy
      when r.cohort='unannounced' then unannounced_copy
      when r.d=date '2027-05-28' then camp_copy else scheduled_copy end,
    description_i18n='{}'::jsonb,
    updated_at=now(),
    field_provenance=coalesce(e.field_provenance,'{}'::jsonb)||jsonb_build_object(
      'h2o_series_20261226',jsonb_build_object(
        'source',source_ref,'actor',actor,'at',now(),'cohort',r.cohort,
        'source_url',r.source_url,'source_entity_id',r.source_entity_id,
        'staging_id',r.staging_id,'raw_staging_hash',r.staging_hash,
        'previous',jsonb_build_object(
          'start_date',r.old_event->'start_date','end_date',r.old_event->'end_date',
          'status',r.old_event->'status','liveness_status',r.old_event->'liveness_status',
          'is_public',r.old_event->'is_public','seo_indexable',r.old_event->'seo_indexable',
          'description',r.old_event->'description','description_i18n',r.old_event->'description_i18n',
          'tagging_processed_at',r.old_event#>'{enrichment_status,tagging_v1,processed_at}')))
  from _h2o_series_repair r
  where e.id=r.id and to_jsonb(e)=r.old_event;
  get diagnostics updated = row_count;
  if updated<>454 then raise exception 'H2O update count changed: %',updated; end if;
  if exists(
    select 1 from _h2o_series_repair r join public.events e on e.id=r.id
    where (to_jsonb(e)-array['start_date','end_date','status','liveness_status','is_public','seo_indexable',
      'description','description_i18n','updated_at','field_provenance','enrichment_status']) is distinct from
      (r.old_event-array['start_date','end_date','status','liveness_status','is_public','seo_indexable',
      'description','description_i18n','updated_at','field_provenance','enrichment_status'])
    -- The ordinary entity_tags_before_write trigger refreshes exactly this
    -- derived timestamp on every content edit. All evidence, reviewed/manual
    -- choices, previous assignments and other enrichment fields must stay equal.
    or (e.enrichment_status #- '{tagging_v1,processed_at}') is distinct from
       ((r.old_event->'enrichment_status') #- '{tagging_v1,processed_at}')
    or (e.enrichment_status#>>'{tagging_v1,processed_at}')::timestamptz is distinct from now()
    or e.description is distinct from (case when r.cohort='closed' then closed_copy
       when r.cohort='unannounced' then unannounced_copy
       when r.d=date '2027-05-28' then camp_copy else scheduled_copy end)
    or e.description_i18n is distinct from '{}'::jsonb
    or e.field_provenance-'h2o_series_20261226' is distinct from r.old_event->'field_provenance'
    or not (e.field_provenance?'h2o_series_20261226')
    or (r.cohort='in_season' and (
      e.start_date is distinct from ((r.d+time '20:45') at time zone 'Europe/Zurich')
      or e.end_date is distinct from ((r.d+time '21:45') at time zone 'Europe/Zurich')
      or not e.is_public or not e.seo_indexable
      or (r.d=date '2027-05-28' and e.status<>'unconfirmed')))
    or (r.cohort='closed' and (e.status<>'cancelled' or e.liveness_status<>'cancelled' or e.end_date is not null))
    or (r.cohort='unannounced' and (e.status<>'unconfirmed' or e.is_public or e.seo_indexable or e.end_date is not null))
  ) then raise exception 'H2O postcondition failed: unexpected event change'; end if;
  if exists(select 1 from _h2o_series_repair r
    join public.event_sources s on s.id=r.source_row_id
    join public.ingestion_staging st on st.id=r.staging_id
    where md5(to_jsonb(s)::text)<>r.source_hash
      or md5(jsonb_build_array(st.raw_data,st.normalized_data)::text)<>r.staging_hash)
  then raise exception 'Source evidence changed'; end if;
  raise notice 'H2O applied % bounded records; review findings still require native reconciliation',updated;
end $repair$;

select cohort,count(*) n,min(d) first_date,max(d) last_date
from _h2o_series_repair group by 1 order by 1;
commit;
