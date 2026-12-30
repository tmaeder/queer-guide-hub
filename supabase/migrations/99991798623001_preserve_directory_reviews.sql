-- Production applied place_alias_review first, then recorded preserve_directory_reviews
-- at the same version. Keep both in order for rebuilds without replaying either on prod.

-- Match aliases even when city assignment differs or more than two listings
-- share a name. This pass only suggests pairs for review.
create or replace function api_private.place_alias_review()
returns integer language plpgsql set search_path='' as $$
declare queued integer;
begin
  with listings as materialized (
    select 'venue' kind,id,name,phone_e164 phone,website_domain site,latitude lat,longitude lng,
      city_id,country_id,quality_score score,verified,data_source,external_id,review_status='pending' pending
    from public.venues where duplicate_of_id is null and review_status in ('approved','pending')
      and category<>'cruising' and not safety_gated and not gated_location_private
      and closed_at is null and closure_status='open'
    union all
    select 'organization',id,name,regexp_replace(phone,'[^0-9]','','g'),website_domain,
      latitude::numeric,longitude::numeric,city_id,country_id,completeness_score,false,null,null,false
    from public.organizations where duplicate_of_id is null and status='active' and claimed_by is null
      and not safety_gated and not gated_location_private and not coalesce(is_defunct,false)
  ), keyed as materialized (
    select *,regexp_replace(api_private.place_name_key(name,''),' (gmbh|inc|llc|ltd|ag|e v|sarl|limited)$','') k,
      regexp_replace(phone,'[^0-9]','','g') digits
    from listings
  ), contacts as materialized (
    select a.kind,a.id l,b.id r,'shared_phone_alias' evidence
    from keyed a join keyed b on a.kind=b.kind and a.digits=b.digits and a.id<b.id
    where length(a.digits)>=8 and least(length(a.k),length(b.k))>=4
      and a.country_id is not distinct from b.country_id and a.country_id is not null
      and (strpos(' '||a.k||' ',' '||b.k||' ')>0 or strpos(' '||b.k||' ',' '||a.k||' ')>0
        or (a.site=b.site and extensions.similarity(a.k,b.k)>=0.55))
      and (public.haversine_m(a.lat,a.lng,b.lat,b.lng)<=75
        or (a.city_id=b.city_id and a.k=b.k and a.site=b.site))
  ), missing as (
    -- A source may have issued both source:name:city and source:name:.
    -- Search historical aliases too, always proposing the current survivor.
    select a.id,coalesce(v.duplicate_of_id,v.id) target
    from keyed a join public.venues v on v.data_source=a.data_source and lower(a.name)=lower(v.name)
    where a.kind='venue' and a.city_id is null and length(a.k)>=7
      and a.external_id ~ '^[^:]+:[^:]+:$' and starts_with(v.external_id,a.external_id)
      and v.city_id is not null and v.review_status='approved' and v.category<>'cruising'
      and not v.safety_gated and not v.gated_location_private
    group by 1,2
  ), candidates as (
    select * from contacts
    union all
    select 'venue',least(id,target),greatest(id,target),'source_alias_missing_city'
    from (select *,count(*) over(partition by id) roots from missing) m
    where roots=1 and id<>target
  ), ranked as (
    select p.*,row(a.pending,not coalesce(a.verified,false),-coalesce(a.score,0),a.id)
                < row(b.pending,not coalesce(b.verified,false),-coalesce(b.score,0),b.id) keep_left
    from candidates p join keyed a on a.kind=p.kind and a.id=p.l join keyed b on b.kind=p.kind and b.id=p.r
    where (a.country_id is null or b.country_id is null or a.country_id=b.country_id)
      and not exists(select from public.dedup_review_queue q where q.entity_type=p.kind
        and least(q.keep_id,q.drop_id)=p.l and greatest(q.keep_id,q.drop_id)=p.r
        and q.status in ('open','approved','rejected'))
  )
  insert into public.dedup_review_queue(entity_type,keep_id,drop_id,confidence,reason,source,status,cluster)
  select kind,case when keep_left then l else r end,case when keep_left then r else l end,
    0,evidence,'place_alias_review','open',jsonb_build_object('auto_eligible',false,'evidence',evidence)
  from ranked order by kind,l,r limit 100 on conflict do nothing;
  get diagnostics queued=row_count;
  return queued;
end $$;
revoke all on function api_private.place_alias_review() from public,anon,authenticated;

do $$
begin
  update public.content_rule_guards set command=
    'select case when s ? ''skipped'' then null else api_private.place_alias_review() end from (select api_private.place_identity_sweep(false,30-(r->>''merged'')::int) s from public.run_venue_premises_dedup(false,30) r where not (r ? ''skipped'')) runs',
    updated_at=now()
  where slug='venue_premises_dedup' and command=
    'select api_private.place_identity_sweep(false,30-(r->>''merged'')::int) from public.run_venue_premises_dedup(false,30) r where not (r ? ''skipped'')';
  if not found then raise exception 'Unexpected place identity guard'; end if;
end $$;

-- Missing source URLs are expected on closure checks. Keep these in the
-- directory research cycle instead of treating them as rejected proposals.
do $patch$
declare
  src text := pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  anchor text := $a$and coalesce(wl.outcome->>'reason','') <> all(keep_reasons)$a$;
  exclusion text := $a$and coalesce(wl.item#>>'{meta,review_type}', '') <> 'directory_closure_check'$a$;
begin
  if position(exclusion in src) > 0 then return; end if;
  if length(src)-length(replace(src,anchor,'')) <> length(anchor) then
    raise exception 'Unexpected default deny filters';
  end if;
  execute replace(src,anchor,anchor||chr(10)||'   '||exclusion);
end $patch$;

update public.review_queue
set status='pending',resolved_at=null,details=details-'resolution'-'review_note'
where review_type='directory_closure_check' and status='rejected'
  and resolved_by is null and details->>'resolution'='default_deny';
