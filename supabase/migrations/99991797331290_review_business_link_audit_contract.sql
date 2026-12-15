-- Business quality audit accepts organizations and marketplace brands only.
-- Keep both sides of the venue link inside its organization's atomic audit.
set local lock_timeout='5s';
do $fix$
declare definition text;old_insert text:=$old$   insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
    values('organization',r.id,'linkage',jsonb_build_object('primary_venue_id',r.previous_primary,'identity',r.old_org#>'{field_provenance,identity}',
      'location',old_location),
     jsonb_build_object('primary_venue_id',r.canonical_primary,'identity',expected_provenance->'identity',
      'location',expected_location,'venue_merge_audit_id',r.merge_audit_id,'human_reviewed',false),'canonical_business_link:v1'),
     ('venue',r.canonical_primary,'linkage',jsonb_build_object('organization_id',r.old_venue->'organization_id'),
      jsonb_build_object('organization_id',r.id,'venue_merge_audit_id',r.merge_audit_id,'human_reviewed',false),'canonical_business_link:v1');
$old$;new_insert text:=$new$   insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
    values('organization',r.id,'linkage',jsonb_build_object('primary_venue_id',r.previous_primary,'identity',r.old_org#>'{field_provenance,identity}',
      'location',old_location,'canonical_venue',jsonb_build_object('id',r.canonical_primary,'organization_id',r.old_venue->'organization_id')),
     jsonb_build_object('primary_venue_id',r.canonical_primary,'identity',expected_provenance->'identity',
      'location',expected_location,'canonical_venue',jsonb_build_object('id',r.canonical_primary,'organization_id',r.id),'venue_merge_audit_id',r.merge_audit_id,'human_reviewed',false),'canonical_business_link:v1');
$new$;
 hash_anchor text:='||va.id::text) input_hash';
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.reconcile_canonical_business_links(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position(old_insert in definition)=0 or position(hash_anchor in definition)=0 then raise exception 'Business link audit contract changed';end if;
 definition:=replace(definition,old_insert,new_insert);
 -- New contract retries old failed inputs once; original failure audits stay intact.
 definition:=replace(definition,hash_anchor,$hash$||va.id::text||':organization_audit:v2') input_hash$hash$);
 execute definition;
end $fix$;
