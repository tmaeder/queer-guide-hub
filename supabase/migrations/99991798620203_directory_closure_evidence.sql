-- Historical organisations, including predecessors of current organisations.
select set_config('app.actor','migration:directory_closure_evidence',true);
with sources(qid,source) as (values
 ('Q6772841','https://www.marriageequality.org/about'),
 ('Q5384179','https://www.freestate-justice.org/about'),
 ('Q132398313','https://chicagolgbthalloffame.org/mattachine-midwest/'),
 ('Q5528634','https://exhibits.library.cornell.edu/HRC/feature/from-funding-to-lobbying'),
 ('Q7552018','https://queerarchives.org.au/app/uploads/2021/02/Catalog-Archival-Collections.pdf#page=40')
)
update public.organizations o set is_defunct=true,status='archived',updated_at=now(),
 field_provenance=o.field_provenance||jsonb_build_object('is_defunct',
 jsonb_build_object('source','editorial','url',s.source,'date',current_date,'before_status',o.status))
from sources s where o.field_provenance#>>'{name,qid}'=s.qid and o.status='active'
 and o.duplicate_of_id is null and not o.is_defunct and o.claimed_by is null
 and not exists(select from public.events e where e.organizer_id=o.id and e.status is distinct from 'cancelled'
   and coalesce(e.end_date,e.start_date)>=current_date);

-- The map and page readers share this selector. Previously the same URL-less
-- rows stayed at the front forever because a skipped probe emits no signal.
-- Rotate independently of success. Reserve every fifth slot for map-only rows.
create or replace function public.venues_due_for_existence_check(p_limit integer default 50)
returns table(id uuid, website text, latitude numeric, longitude numeric, check_reason text)
language sql stable security definer set search_path='' as $$
  with pool as (
    select v.id, v.website ~* '^https?://[^[:space:]]+$' is true as web
    from public.venues v
    where not v.safety_gated and not v.gated_location_private and v.duplicate_of_id is null and v.closed_at is null
      and v.review_status='approved' and v.closure_status in ('open','unknown')
      and (v.website ~* '^https?://[^[:space:]]+$' or (v.latitude is not null and v.longitude is not null))
  ), ranked as (
    select id,web,row_number() over(partition by web order by id)-1 as pos,
           count(*) over(partition by web) as n
    from pool
  ), rotated as (
    select id,web,mod(pos + n - mod(
      case when web then floor(extract(epoch from (now()-timestamptz '2026-12-30 UTC'))/1800)::bigint * 7
           else (current_date-date '2026-12-30')::bigint * 8 end,n),n) as slot
    from ranked
  ), batch as (
    select id,web,case when web then slot + slot/4 else 5*slot+4 end as priority
    from rotated order by priority limit greatest(1,least(p_limit,1000))
  )
  select v.id,case when b.web then v.website end,v.latitude,v.longitude,
         case when b.web then 'website_rotation' else 'map_rotation' end
  from batch b join public.venues v on v.id=b.id order by b.priority
$$;

-- No status changes from heuristics. Reviewers can distinguish a dead link
-- from a closed premises, and an organisation from its former premises.
create or replace function api_private.directory_closure_watch()
returns jsonb language plpgsql set search_path='' as $$
declare added integer; cleared integer;
begin
  perform pg_advisory_xact_lock(hashtext('directory_closure_watch'));
  with active as materialized (
    select 'venue' as kind,id,website from public.venues
    where not safety_gated and not gated_location_private and duplicate_of_id is null and closed_at is null and review_status='approved'
      and closure_status in ('open','unknown')
    union all
    select 'organization',id,website from public.organizations
    where not safety_gated and not gated_location_private and duplicate_of_id is null and status='active' and not is_defunct
  ), evidence(kind,id,reason,detail) as (
    select entity_type,entity_id,'Website returned 404',input_url
    from public.content_link_checks c join active a on a.kind=c.entity_type and a.id=c.entity_id
    where c.field='website' and c.input_url=a.website and c.link_status='gone_404'
      and c.last_checked_at>now()-interval '30 days'
      and not exists (select from public.venues v where c.entity_type='venue' and v.id=c.entity_id
        and v.url_checked_at>c.last_checked_at and v.url_status='ok' and v.website=c.input_url)
    union all
    -- The legacy checker can also probe booking links. Require a website
    -- and do not override a newer result for that same website.
    select 'venue',v.id,'Website check failed',v.website
    from public.venues v
    where v.url_status='broken' and v.url_checked_at>now()-interval '30 days'
      and v.website ~* '^https?://' and not exists (
        select from public.content_link_checks c where c.entity_type='venue' and c.entity_id=v.id
        and c.field='website' and c.input_url=v.website and
        (c.last_checked_at>=v.url_checked_at or (c.link_status='gone_404' and c.last_checked_at>now()-interval '30 days')))
    union all
    select 'venue',venue_id,'Provider reports closure',source_slug||' '||
      coalesce(payload#>>'{raw,date_closed}',payload#>>'{raw,operating_status}')
    from public.venue_sources
    where (source_slug='foursquare_os' and payload#>>'{raw,date_closed}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and (payload#>>'{raw,date_closed}')<=to_char(current_date,'YYYY-MM-DD'))
      or (source_slug='overture' and payload#>>'{raw,operating_status}'='permanently_closed')
    union all
    select 'venue',s.entity_id,'Website contains closure evidence',s.details->>'url'
    from public.entity_existence_signals s join active a on a.id=s.entity_id and a.kind=s.entity_type
    where s.entity_type='venue' and s.observed_at>now()-interval '60 days'
      and s.signal_kind in ('content_closed_phrase','jsonld_status') and s.verdict='dead'
      and s.details->>'url'=a.website
    union all
    select 'venue',v.id,'Matches closed premises',c.closure_source
    from public.venues c join public.venues v on v.city_id=c.city_id
      and lower(v.address)=lower(c.address) and length(trim(c.address))>=6
      and regexp_replace(lower(v.name),'^(club |bar )','')=regexp_replace(lower(c.name),'^(club |bar )','')
    where c.closure_status='permanently_closed' and c.closure_source is not null
    union all
    select 'organization',id,'Check whether organisation still operates',
      coalesce(dissolved_at::text,left(description,220))
    from public.organizations
    where dissolved_at<=current_date or left(description,200) ~*
      '\m(defunct|disbanded|ceased operations|was dissolved|permanently closed)\M'
      or (field_provenance#>>'{name,source}'='wikipedia' and left(description,110) ~* '\mwas (an?|the)\M')
  ), candidates as materialized (
    select a.kind,a.id,string_agg(distinct reason||': '||detail,E'\n' order by reason||': '||detail) as evidence
    from active a join evidence e using(kind,id) group by a.kind,a.id
  ), refreshed as (
    update public.review_queue q set details=q.details||jsonb_build_object('evidence',c.evidence)
    from candidates c
    where q.review_type='directory_closure_check' and q.status='pending'
      and q.entity_type=c.kind and q.entity_id=c.id and q.details->>'evidence' is distinct from c.evidence
    returning 1
  ), resolved as (
    update public.review_queue q set status='resolved',resolved_at=now(),
      details=q.details||'{"auto_cleared":true}'::jsonb
    where q.review_type='directory_closure_check' and q.status='pending'
      and q.resolved_by is null and not exists (
        select from candidates c where c.kind=q.entity_type and c.id=q.entity_id)
    returning 1
  ), queued as (
    insert into public.review_queue(entity_type,entity_id,review_type,status,details)
    select kind,id,'directory_closure_check','pending',
      jsonb_build_object('evidence',evidence,'requires_confirm',true,
        'reason','Verify current operation. Website failure alone does not establish closure.')
    from candidates c where not exists (
      select from public.review_queue q where q.entity_type=c.kind and q.entity_id=c.id
        and q.review_type='directory_closure_check' and (q.status='pending' or
          (q.details->>'evidence'=c.evidence and coalesce(q.resolved_at,q.created_at)>now()-interval '90 days'
           and not (q.details ? 'auto_cleared'))))
    returning 1
  )
  select (select count(*) from queued),(select count(*) from resolved) into added,cleared;
  return jsonb_build_object('queued',added,'cleared',cleared);
end $$;
revoke all on function api_private.directory_closure_watch() from public,anon,authenticated,service_role;
select api_private.directory_closure_watch();
