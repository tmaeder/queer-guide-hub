-- Extend the guarded daily premises job. Shared domains can represent many
-- branches. Only collapse two isolated records with independent evidence.
create or replace function api_private.place_name_key(label text, city text)
returns text language sql stable strict set search_path='' as $$
  with keys as (
    select trim(regexp_replace(lower(extensions.unaccent(label)), '[^[:alnum:]]+', ' ', 'g')) n,
           trim(regexp_replace(lower(extensions.unaccent(city)), '[^[:alnum:]]+', ' ', 'g')) c
  )
  select regexp_replace(case when length(c)>=3 and right(n,length(c)+1)=' '||c
    then left(n,length(n)-length(c)-1) else n end, '^(the )| (nightclub|bar|discotheque|menswear)$','','g')
  from keys
$$;
revoke all on function api_private.place_name_key(text,text) from public,anon,authenticated;

create or replace function api_private.place_identity_sweep(dry_run boolean default true, merge_cap int default 10)
returns jsonb language plpgsql set search_path='' as $$
declare
  p record;
  merged int:=0;
  queued int:=0;
  eligible int:=0;
  locked int;
  result jsonb;
begin
  if dry_run is null then raise exception 'Specify dry run'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('venue-premises-dedup',81211)) then
    return jsonb_build_object('skipped','already_running');
  end if;
  for p in
    with places as materialized (
      select 'venue' kind,v.id,v.name,v.city_id,v.country_id,v.address,v.website_domain domain,
        v.phone_e164 phone,v.category::text category,v.organization_id owner_id,
        v.platform_ids->>'google' google,v.quality_score score,v.updated_at,v.verified,
        v.latitude,v.longitude
      from public.venues v
      where v.duplicate_of_id is null and v.review_status='approved' and v.category<>'cruising'
        and v.closed_at is null and v.closure_status='open' and not v.safety_gated and not v.gated_location_private
      union all
      select 'organization',o.id,o.name,o.city_id,o.country_id,o.address,o.website_domain,
        regexp_replace(o.phone,'[^0-9]','','g'),null,null,null,o.completeness_score,o.updated_at,false,
        o.latitude::numeric,o.longitude::numeric
      from public.organizations o
      where o.duplicate_of_id is null and o.status='active' and o.claimed_by is null
        and not o.safety_gated and not o.gated_location_private and not coalesce(o.is_defunct,false)
    ), keyed as materialized (
      select s.*,api_private.place_name_key(s.name,coalesce(c.name,'')) k
      from places s left join public.cities c on c.id=s.city_id where s.country_id is not null
    ), ranked as (
      select *,row_number() over w rn,count(*) over w total from keyed
      where length(k)>=4
      window w as (partition by kind,country_id,k,case when kind='venue' then city_id end
                   order by verified desc nulls last,score desc nulls last,id
                   rows between unbounded preceding and unbounded following)
    ), matches as materialized (
      select a.kind,a.id l,b.id r,true isolated
      from ranked a join ranked b on a.kind=b.kind and a.country_id=b.country_id and a.k=b.k
       and (a.city_id=b.city_id or (a.kind='organization' and (a.city_id is null or b.city_id is null)))
      where a.total=2 and b.total=2 and a.rn=1 and b.rn=2
      union all
      -- Different names on the same site can be separate services. Review only.
      select a.kind,a.id,b.id,false
      from keyed a join keyed b on a.kind=b.kind and a.country_id=b.country_id
       and a.city_id=b.city_id and a.domain=b.domain and a.id<b.id
      where length(a.domain)>4 and a.k<>b.k and extensions.similarity(a.k,b.k)>=0.4
    ), pairs as materialized (
      select m.isolated,a.kind,a.id keep_id,b.id drop_id,a.updated_at ka,b.updated_at da,
        a.city_id=b.city_id same_city,a.domain=b.domain and length(a.domain)>4 same_domain,
        a.phone=b.phone and length(a.phone)>=8 same_phone,
        a.address=b.address and a.address~'[0-9]' and length(a.address)>7 same_address,
        public.haversine_m(a.latitude,a.longitude,b.latitude,b.longitude)<=35 nearby,
        not coalesce(b.verified,false) and a.category=b.category and a.owner_id is not distinct from b.owner_id
          and (a.google is null or b.google is null or a.google=b.google) compatible,
        lower(a.name)=lower(b.name) exact_name
      from matches m join keyed a on a.id=m.l and a.kind=m.kind join keyed b on b.id=m.r and b.kind=a.kind
    )
    select *,isolated and kind='venue' and compatible and same_city and same_phone and same_domain
      and same_address and nearby as auto_merge
    from pairs x
    where ((same_city and (same_address or (same_domain and same_phone) or (nearby and (same_domain or same_phone))))
        or (kind='organization' and exact_name and (same_domain or same_phone or not coalesce(same_city,false))))
      and not exists(select from public.dedup_review_queue q where q.entity_type=x.kind
        and least(q.keep_id,q.drop_id)=least(x.keep_id,x.drop_id)
        and greatest(q.keep_id,q.drop_id)=greatest(x.keep_id,x.drop_id)
        and q.status in ('approved','rejected','open'))
    order by auto_merge desc nulls last,keep_id limit 100
  loop
    if p.auto_merge then
      eligible:=eligible+1;
      if dry_run or merged>=least(10,greatest(0,merge_cap)) then continue; end if;
      perform 1 from public.venues where (id,updated_at) in ((p.keep_id,p.ka),(p.drop_id,p.da))
        and duplicate_of_id is null order by id for update skip locked;
      get diagnostics locked = row_count;
      if locked<>2 or exists(select from public.dedup_review_queue
        where entity_type='venue' and keep_id in(p.keep_id,p.drop_id) and drop_id in(p.keep_id,p.drop_id)
          and status in ('approved','rejected','open')) then continue; end if;
      result:=public.merge_venues(p.keep_id,p.drop_id);
      update public.venue_merge_audit set details=details||'{"policy":"place_identity_v1"}'::jsonb
        where id=(result->>'audit_id')::uuid;
      update public.organizations set primary_venue_id=p.keep_id
        where primary_venue_id=p.drop_id and duplicate_of_id is null;
      update public.venue_slug_redirects set venue_id=p.keep_id where venue_id=p.drop_id;
      update public.dedup_review_queue set status='superseded',reviewed_at=now()
        where entity_type='venue' and status='open' and p.drop_id in(keep_id,drop_id);
      merged:=merged+1;
    else
      if not dry_run then
        if p.kind='venue' and exists(select from public.venues
          where id in(p.keep_id,p.drop_id) and duplicate_of_id is not null) then continue; end if;
        insert into public.dedup_review_queue(entity_type,keep_id,drop_id,confidence,reason,source,status,cluster)
        values(p.kind,p.keep_id,p.drop_id,0,'Similar names. Check location, ownership and services.',
          'place_identity_v1','open',jsonb_build_object('auto_eligible',false,'same_domain',p.same_domain,
          'same_phone',p.same_phone,'same_address',p.same_address,'nearby',p.nearby,'same_city',p.same_city))
        on conflict do nothing;
        if not found then continue; end if;
      end if;
      queued:=queued+1;
    end if;
  end loop;
  return jsonb_build_object('dry_run',dry_run,'eligible',eligible,'merged',merged,'review',queued);
end $$;
revoke all on function api_private.place_identity_sweep(boolean,int) from public,anon,authenticated;

-- Reuse existing pause switch, advisory lock and total daily cap.
do $$
begin
  update public.content_rule_guards set command=
    'select api_private.place_identity_sweep(false,30-(r->>''merged'')::int) from public.run_venue_premises_dedup(false,30) r where not (r ? ''skipped'')',
    updated_at=now()
  where slug='venue_premises_dedup' and command='select public.run_venue_premises_dedup(false, 30)';
  if not found then raise exception 'Unexpected premises guard command'; end if;
end $$;
