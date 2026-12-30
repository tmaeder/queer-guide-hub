-- Read-only upper bound on missing evidence. Text matches are candidates, never approvals.
with months as (
 select e.venue_id, count(distinct date_trunc('month',e.start_date at time zone coalesce(z.name,'UTC'))) n,
 bool_or(e.is_recurring and e.recurrence_rule is not null) as series
 from public.events e left join pg_timezone_names z on z.name=e.timezone
 where e.venue_id is not null and e.is_public and e.review_status='approved'
 and e.status in ('active','completed') and e.duplicate_of_id is null
 and e.start_date>=date_trunc('month',now())-interval '11 months' and e.start_date<date_trunc('month',now())+interval '1 month'
 group by e.venue_id
), inventory as (
 select v.id,coalesce(v.data_source,'unknown') source,v.category,
 case when v.category='cruising' or v.safety_gated then 'protected'
 when m.n>=3 or m.series then 'check_programme'
 when h.kind in ('queer','welcoming') or concat_ws(' ',v.name,v.description) ~* '\m(gay|lesbian|queer|lgbt|transgender|schwul|lesbisch)' then 'check_source'
 when m.n>0 then 'event_only' else 'no_local_signal' end outcome
 from public.venues v left join months m on m.venue_id=v.id
 left join public.hotel_queer_evidence h on h.venue_id=v.id
 where v.review_status='approved' and v.duplicate_of_id is null and v.closed_at is null
 union all
 select id,'organization','organization',case when safety_gated then 'protected'
 when concat_ws(' ',name,description) ~* '\m(gay|lesbian|queer|lgbt|transgender|schwul|lesbisch)' then 'check_source'
 else 'no_local_signal' end from public.organizations where status='active' and duplicate_of_id is null
)
select source,category,outcome,count(*) profiles from inventory
group by grouping sets ((source,category,outcome),(outcome)) order by 1 nulls first,2,3;
