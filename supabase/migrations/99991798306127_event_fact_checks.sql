-- Two checks for facts that go wrong without any visible error, read by the nightly health check.
--
-- 1. human_value_regressions: a value a person set, later changed by an automatic job. Fills of
--    empty values and declared repairs (they name their actor) do not count. Measured for the 14
--    days to 2026-12-26: 11 cases, among them two venues set to "cruising" and reset to "bar".
-- 2. event_source_date_conflicts: an upcoming event whose own source now gives another date. The
--    import only fills empty dates, so a moved event keeps its old date and nothing reports it.
--    Events whose date was set by a person or a declared repair are left out.
-- Both only report. Which side is right needs the organiser's page, not a rule.
set local lock_timeout='5s';

create or replace function public.human_value_regressions(p_hours integer default 36)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_result jsonb;
 v_fields constant text[]:=array['title','name','start_date','end_date','venue_id','venue_name','address','city_id',
  'event_type','category','price_min','is_free','age_restriction','website','ticket_url','phone'];
begin
 perform public.assert_admin_or_internal();
 with recent as (
  select n.source_table,n.source_id,n.seq,n.after,n.created_at,f.field from public.content_revisions n
  cross join lateral unnest(n.changed_fields) f(field)
  where n.actor_kind='system' and n.op='U' and n.created_at>now()-make_interval(hours=>least(greatest(coalesce(p_hours,36),1),336))
   and n.source_table in ('events','venues') and n.changed_fields && v_fields and f.field=any(v_fields)
 ), hits as (
  select r.source_table,r.source_id,r.field,r.created_at,p.after->r.field human_value,r.after->r.field machine_value
  from recent r cross join lateral (
   select x.after,x.actor_kind from public.content_revisions x
   where x.source_table=r.source_table and x.source_id=r.source_id and x.seq<r.seq and r.field=any(x.changed_fields)
   order by x.seq desc limit 1
  ) p where p.actor_kind='human' and coalesce(p.after->>r.field,'')<>'' and (p.after->r.field) is distinct from (r.after->r.field)
 )
 select jsonb_build_object('probe_ok',true,'changes_checked',(select count(*) from recent),'regressions',(select count(*) from hits),
  'examples',(select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc),'[]')
   from (select * from hits order by created_at desc limit 20) h)) into v_result;
 return v_result;
end $fn$;

create or replace function public.event_source_date_conflicts(p_days integer default 14)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_result jsonb;
begin
 perform public.assert_admin_or_internal();
 with stated as (
  select e.id,e.title,e.data_source,e.start_date,coalesce(z.name,'UTC') tz,es.source_url,es.last_seen_at,
   coalesce(es.payload#>>'{normalized,start_date}',es.payload#>>'{normalized,dates,start}') stated
  from public.event_sources es join public.events e on e.id=es.event_id
  left join (select name from pg_catalog.pg_timezone_names) z on z.name=e.timezone
  where es.last_seen_at>now()-make_interval(days=>least(greatest(coalesce(p_days,14),1),60))
   and es.source_slug=e.data_source and es.source_entity_id=e.external_id
   and e.duplicate_of_id is null and e.status='active' and e.review_status is distinct from 'archived' and e.start_date>=now()
 ), parsed as materialized (
  select s.*,case when pg_input_is_valid(s.stated,'timestamptz') then s.stated::timestamptz end source_date from stated s
 ), conflicts as materialized (
  select p.id,p.title,p.data_source,p.start_date,p.source_date,p.source_url,p.last_seen_at from parsed p
  where p.source_date is not null and case
   -- Midnight UTC is how sources write a day without a time: compare the day only.
   when (p.source_date at time zone 'UTC')::time='00:00' then (p.source_date at time zone 'UTC')::date
    not in ((p.start_date at time zone 'UTC')::date,(p.start_date at time zone p.tz)::date)
   when (p.start_date at time zone 'UTC')::time='00:00' then (p.start_date at time zone 'UTC')::date
    not in ((p.source_date at time zone 'UTC')::date,(p.source_date at time zone p.tz)::date)
   else abs(extract(epoch from p.source_date-p.start_date))>=900 end
 ), unexplained as (
  select c.* from conflicts c where not exists(select 1 from public.content_revisions r where r.source_table='events'
   and r.source_id=c.id and 'start_date'=any(r.changed_fields) and (r.actor_kind<>'system' or r.actor is not null))
 )
 select jsonb_build_object('probe_ok',true,'events_checked',(select count(*) from parsed where source_date is not null),
  'conflicts',(select count(*) from unexplained),
  'examples',(select coalesce(jsonb_agg(to_jsonb(u) order by u.start_date),'[]') from (select * from unexplained order by start_date limit 20) u))
 into v_result;
 return v_result;
end $fn$;

revoke all on function public.human_value_regressions(integer) from public,anon,authenticated;
revoke all on function public.event_source_date_conflicts(integer) from public,anon,authenticated;
grant execute on function public.human_value_regressions(integer) to service_role;
grant execute on function public.event_source_date_conflicts(integer) to service_role;

insert into public.pipeline_explanations(key,title,body,what_now,severity) values
('pipeline-validate:E_SERIES_OVERLAPPING_SPANS','Series dates run into each other',
 'At least three dates of this series each end after the next one begins, so the source gave every date the end of the whole season. The affected dates were not published.',
 'Check one date on the organiser page. If the source is wrong, no action is needed: corrected dates are accepted on the next import.','blocking')
on conflict(key) do nothing;
