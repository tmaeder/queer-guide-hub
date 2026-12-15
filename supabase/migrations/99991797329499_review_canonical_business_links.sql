-- Follow audited venue merges when the canonical venue has no business owner.
-- Repair generated, unclaimed profiles; retain existing facts and native gap fills.
set local lock_timeout='5s';
create function api_private.reconcile_canonical_business_links(p_batch integer default 10,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;after_org jsonb;after_venue jsonb;expected_org jsonb;expected_provenance jsonb;
 old_location jsonb;expected_location jsonb;n integer:=0;changed integer:=0;failed integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Automatic business links require an internal actor';end if;
 if not exists(select 1 from public.admin_automations where slug='business_brand_quality_refresh' and enabled)
  or exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_canonical_business_links'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in
  select o.id,o.primary_venue_id previous_primary,k.id canonical_primary,va.id merge_audit_id,
   to_jsonb(o.*) old_org,to_jsonb(k.*) old_venue,to_jsonb(d.*) old_duplicate,input.input_hash
  from public.organizations o
  join public.venues d on d.id=o.primary_venue_id and d.organization_id=o.id
  join public.venues k on k.id=d.duplicate_of_id and k.organization_id is null
   and k.duplicate_of_id is null and k.closed_at is null and k.review_status='approved'
  join lateral(select a.id from public.venue_merge_audit a where a.drop_id=d.id and a.keep_id=k.id
   and a.undone_at is null order by a.created_at desc limit 1 for share of a) va on true
  cross join lateral(select md5((to_jsonb(o.*)-array['updated_at','quality_checked_at','quality_dimensions'])::text
   ||(to_jsonb(k.*)-'updated_at')::text||(to_jsonb(d.*)-'updated_at')::text||va.id::text) input_hash offset 0) input
  where o.status='active' and o.duplicate_of_id is null and o.roles=array['venue']::text[]
   and o.claimed_by is null and o.claim_status='unclaimed' and o.last_verified_at is null
   and o.safety_gated is not distinct from k.safety_gated
   and o.city_id=k.city_id and o.country_id=k.country_id and d.city_id=k.city_id and d.country_id=k.country_id
   and o.field_provenance#>>'{identity,source}'='unified_location'
   and o.field_provenance#>>'{identity,venue_id}'=d.id::text
   and coalesce(o.field_provenance#>'{identity,ambiguous_candidates}','[]'::jsonb)='[]'::jsonb
   and not(o.field_provenance?'primary_venue_id')
   and not exists(select 1 from jsonb_each(case when jsonb_typeof(o.field_provenance)='object' then o.field_provenance else '{}'::jsonb end) p
    where p.value->>'human_reviewed'='true' or nullif(p.value->>'reviewed_by','') is not null)
   and not exists(select 1 from public.venues other where other.organization_id=o.id and other.duplicate_of_id is null and other.id<>k.id)
   and not exists(select 1 from public.organizations other where other.primary_venue_id=k.id and other.duplicate_of_id is null and other.id<>o.id)
   and not exists(select 1 from public.hotels other where other.organization_id=o.id)
   and not exists(select 1 from public.marketplace_brands other where other.organization_id=o.id)
   and not exists(select 1 from public.marketplace_merchants other where other.organization_id=o.id)
   and not exists(select 1 from public.affiliate_partners other where other.organization_id=o.id)
   and not exists(select 1 from public.news_sources other where other.organization_id=o.id)
   and not exists(select 1 from public.content_revisions cr where cr.source_table='organizations' and cr.source_id=o.id and cr.actor_kind='human')
   and not exists(select 1 from public.content_revisions cr where cr.source_table='venues' and cr.source_id=d.id and cr.actor_kind='human')
   and not exists(select 1 from public.content_revisions cr where cr.source_table='venues' and cr.source_id=k.id and cr.actor_kind='human')
   and not exists(select 1 from public.entity_quality_findings f where f.entity_type='organization' and f.entity_id=o.id
    and f.dimension='linkage' and (f.waived_at is not null or coalesce(f.evidence,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution']))
   and not exists(select 1 from public.review_queue q where q.entity_type in('organization','organizations') and q.entity_id=o.id
    and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','hard_blocker']))
   and not exists(select 1 from public.review_queue q where q.entity_type in('venue','venues') and q.entity_id in(d.id,k.id)
    and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','hard_blocker']))
   and not exists(select 1 from public.business_brand_quality_events a where a.entity_type='organization' and a.entity_id=o.id
    and a.reason_code='canonical_business_link_failed:v1' and a.previous_value->>'input_hash'=input.input_hash)
  order by o.id limit greatest(0,least(coalesce(p_batch,10),100)) for update of o,d,k skip locked
 loop
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  begin
   -- Attach before changing primary so each gap fill is checked and audited below.
   update public.venues set organization_id=r.id,updated_at=now() where id=r.canonical_primary and organization_id is null;
   if not found then raise exception 'Canonical venue owner changed';end if;
   expected_provenance:=jsonb_set(r.old_org->'field_provenance','{identity}',
    (r.old_org#>'{field_provenance,identity}')||jsonb_build_object('venue_id',r.canonical_primary,
     'previous_venue_id',r.previous_primary,'venue_merge_audit_id',r.merge_audit_id,'canonicalized_at',now(),'human_reviewed',false));
   old_location:=jsonb_build_object('address',r.old_org->'address','postal_code',r.old_org->'postal_code',
    'timezone',r.old_org->'timezone','latitude',r.old_org->'latitude','longitude',r.old_org->'longitude');
   expected_location:=old_location;
   -- Match inherit_primary_entity_location: a different existing address wins.
   if nullif(btrim(r.old_org->>'address'),'') is null or lower(btrim(r.old_org->>'address')) is not distinct from lower(btrim(r.old_venue->>'address')) then
    expected_location:=jsonb_build_object(
     'address',coalesce(nullif(btrim(r.old_org->>'address'),''),r.old_venue->>'address'),
     'postal_code',coalesce(nullif(btrim(r.old_org->>'postal_code'),''),r.old_venue->>'postal_code'),
     'timezone',coalesce(nullif(btrim(r.old_org->>'timezone'),''),r.old_venue->>'timezone'),
     'latitude',case when r.old_org->>'latitude' is null and r.old_org->>'longitude' is null then r.old_venue->'latitude' else r.old_org->'latitude' end,
     'longitude',case when r.old_org->>'latitude' is null and r.old_org->>'longitude' is null then r.old_venue->'longitude' else r.old_org->'longitude' end);
   end if;
   if expected_location is distinct from old_location then
    expected_provenance:=expected_provenance||jsonb_build_object('location_inheritance',jsonb_build_object(
     'source_table','venues','source_id',r.canonical_primary,'at',now(),'human_reviewed',false,
     'contract','canonical_business_link:v1','fields',(select jsonb_agg(key order by key) from jsonb_each(expected_location) where value is distinct from old_location->key)));
   end if;
   expected_org:=r.old_org||expected_location||jsonb_build_object('primary_venue_id',r.canonical_primary,'field_provenance',expected_provenance);
   if expected_location is distinct from old_location then
    -- Explicit location assignments also run the native address/coordinate guards.
    update public.organizations set primary_venue_id=r.canonical_primary,field_provenance=expected_provenance,updated_at=now(),
     address=expected_location->>'address',postal_code=expected_location->>'postal_code',timezone=expected_location->>'timezone',
     latitude=(expected_location->>'latitude')::numeric,longitude=(expected_location->>'longitude')::numeric
     where id=r.id and primary_venue_id=r.previous_primary;
   else
    update public.organizations set primary_venue_id=r.canonical_primary,field_provenance=expected_provenance,updated_at=now()
     where id=r.id and primary_venue_id=r.previous_primary;
   end if;
   if not found then raise exception 'Business primary venue changed';end if;
   select to_jsonb(o.*) into strict after_org from public.organizations o where id=r.id;
   select to_jsonb(v.*) into strict after_venue from public.venues v where id=r.canonical_primary;
   if after_org-'updated_at' is distinct from expected_org-'updated_at'
    or after_venue-array['organization_id','updated_at'] is distinct from r.old_venue-array['organization_id','updated_at']
    or after_venue->>'organization_id' is distinct from r.id::text
    or (select to_jsonb(d.*) from public.venues d where id=r.previous_primary) is distinct from r.old_duplicate
   then raise exception 'Native business link changed unrelated content';end if;
   insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
    values('organization',r.id,'linkage',jsonb_build_object('primary_venue_id',r.previous_primary,'identity',r.old_org#>'{field_provenance,identity}',
      'location',old_location),
     jsonb_build_object('primary_venue_id',r.canonical_primary,'identity',expected_provenance->'identity',
      'location',expected_location,'venue_merge_audit_id',r.merge_audit_id,'human_reviewed',false),'canonical_business_link:v1'),
     ('venue',r.canonical_primary,'linkage',jsonb_build_object('organization_id',r.old_venue->'organization_id'),
      jsonb_build_object('organization_id',r.id,'venue_merge_audit_id',r.merge_audit_id,'human_reviewed',false),'canonical_business_link:v1');
   changed:=changed+1;
  exception when others then
   failed:=failed+1;
   insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
    values('organization',r.id,'linkage',jsonb_build_object('input_hash',r.input_hash,'primary_venue_id',r.previous_primary),
     jsonb_build_object('error_code',sqlstate,'human_reviewed',false),'canonical_business_link_failed:v1');
  end;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'candidates',n,'changed',changed,'failed',failed);
end $fn$;
revoke all on function api_private.reconcile_canonical_business_links(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_canonical_business_links(integer,boolean) to service_role;
select cron.schedule('business_canonical_link_repair','6-59/15 * * * *',$cron$
 set statement_timeout='110s';
 select api_private.reconcile_canonical_business_links(10,false)
 where exists(select 1 from public.admin_automations where slug='business_brand_quality_refresh' and enabled);
$cron$);
