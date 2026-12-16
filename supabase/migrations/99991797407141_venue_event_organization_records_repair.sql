set local lock_timeout='5s';
set local statement_timeout='180s';
select set_config('app.actor','migration:venue_event_organization_records_repair',true);

create temp table _entity_sources on commit drop as
select s.id,s.venue_id,s.source_slug,s.source_entity_id,s.source_url,
 api_private.directory_nonvenue_kind(s.source_slug,s.payload->'raw',
  coalesce(s.payload->'normalized','{}')||jsonb_build_object(
   'name',v.name,'description',v.description,'category',v.category,'sourceId',s.source_entity_id,
   'location',jsonb_build_object('address',v.address),
   'metadata',jsonb_build_object('url',coalesce(s.source_url,s.payload#>>'{raw,url}',s.payload#>>'{raw,permalink}')))) kind
from public.venue_sources s join public.venues v on v.id=s.venue_id
where s.source_slug in ('gayout','queer-connect','lavenderatlas','spartacus')
 and v.duplicate_of_id is null and v.review_status<>'archived';
create index on _entity_sources(venue_id);
create index on _entity_sources(id);
analyze _entity_sources;

-- A directory's organization section includes genuine centres, clinics and
-- shelters. Retire only nonphysical placeholders; retain ambiguous offices.
create temp table _entity_nonvenues on commit drop as
select v.id,min(s.kind) kind,to_jsonb(v) before_row,null::uuid organization_id,
 null::jsonb organization_before,false organization_created
from public.venues v join _entity_sources s on s.venue_id=v.id
where s.kind is not null
 and coalesce(v.enrichment_status#>>'{nonvenue_candidate,status}','')<>'rejected'
 and (s.kind in ('event','event_series') or (
  (v.category in ('community_center','other') or s.source_slug='lavenderatlas')
  and (public.normalize_name(v.address)=public.normalize_name(v.city)
   or nullif(btrim(v.address),'') is null
   or v.address ~* 'no public (office|address)|no (fixed|public) (premises|location|office)|operates remotely|online platform|rotating venues|various venues'
   or (v.address !~ '[0-9]' and v.address like coalesce(v.city,'')||',%'
    and v.address !~* '\m(street|avenue|road|rue|via|strasse|straße|platz|square|lane|drive|boulevard)\M'))
  and (coalesce(v.name,'')||' '||coalesce(v.description,'')||' '||coalesce(v.address,'')) !~* 'cent[erou]|zentrum|health|clinic|check.?point|shelter|maison|casa|huis|haus|house|library|biblioth|museum|theat|caf[eé]|book|libr[ea]|space|hub|sauna|\mbar\M|clubhouse|therapy|counselling|testing|cegidd|hospital|h[ôo]pital|kabkis|aids.?hilfe|aidshilfe|aides|acon|refuge|raum|office|tennis|archive|church|cathedral|out.of.the.closet|love.?yourself|spot|sexual.health|centrum|centru|centro|kulturhaus|kultursenter|keskus|huset|dům světla|pride place|the proud trust'))
 -- An independently sourced physical location wins over a mismerged directory
 -- listing. Do not archive it merely because one source has another type.
 and not exists(select 1 from public.venue_sources x where x.venue_id=v.id
  and not exists(select 1 from _entity_sources proof where proof.id=x.id and proof.kind=s.kind))
group by v.id having count(distinct s.kind)=1;
create unique index on _entity_nonvenues(id);
analyze _entity_nonvenues;

-- Source identity, existing ownership, or exact name/domain/locality can reuse
-- an organization. Conflicting identities require review, never an auto-merge.
create temp table _entity_organizations on commit drop as
select n.id venue_id,o.id organization_id
from _entity_nonvenues n join public.venues v on v.id=n.id
join public.organizations o on o.id=v.organization_id and o.duplicate_of_id is null where n.kind='organization'
union
select n.id,o.id from _entity_nonvenues n join public.venues v on v.id=n.id
join public.organizations o on o.duplicate_of_id is null and o.city_id=v.city_id and o.country_id=v.country_id
 and lower(btrim(o.name))=lower(btrim(v.name))
 and nullif(public.org_normalize_domain(v.website),'')=public.org_normalize_domain(o.website)
where n.kind='organization'
union
select n.id,o.id from _entity_nonvenues n join _entity_sources s on s.venue_id=n.id and s.source_slug='gayout'
join public.organizations o on o.duplicate_of_id is null and o.field_provenance#>>'{gayout,source_id}'=s.source_entity_id
where n.kind='organization'
union
select n.id,o.id from _entity_nonvenues n join _entity_sources s on s.venue_id=n.id
join public.ingestion_staging st on st.source_name=s.source_slug and st.source_entity_id=s.source_entity_id and st.target_table='organizations'
join public.organizations o on o.id=st.target_record_id and o.duplicate_of_id is null where n.kind='organization';
create index on _entity_organizations(venue_id);
analyze _entity_organizations;

-- Do not adopt an identity from a different country or revive a merged owner.
delete from _entity_nonvenues n using public.venues v
where n.id=v.id and n.kind='organization' and (
 (select count(*) from _entity_organizations c where c.venue_id=n.id)>1
 or exists(select 1 from _entity_organizations c join public.organizations o on o.id=c.organization_id
  where c.venue_id=n.id and o.country_id is not null and v.country_id is not null and o.country_id<>v.country_id)
 or (v.organization_id is not null and not exists(select 1 from _entity_organizations c where c.venue_id=n.id and c.organization_id=v.organization_id)));

update _entity_nonvenues n set organization_id=o.id,organization_before=to_jsonb(o)
from _entity_organizations c join public.organizations o on o.id=c.organization_id where c.venue_id=n.id;
update _entity_nonvenues n set organization_id=o.id,organization_before=to_jsonb(o)
from public.venues v join public.organizations o on o.id=v.organization_id and o.duplicate_of_id is null
where n.id=v.id and n.kind in('event','event_series');
update _entity_nonvenues set organization_id=gen_random_uuid(),organization_created=true
where kind='organization' and organization_id is null;

insert into public.organizations(id,name,slug,roles,status,website,website_domain,city_id,country_id,
 description,email,phone,logo_url,images,tags,target_groups,safety_gated,primary_venue_id,field_provenance)
select n.organization_id,v.name,public.generate_slug(v.name)||'-identity-'||v.id,
 array[case when v.description ~* '\mevents? production company\M' then 'organizer' else 'community' end],case when v.review_status='approved' then 'active' else 'draft' end,
 v.website,public.org_normalize_domain(v.website),v.city_id,v.country_id,v.description,v.email,v.phone,
 v.logo_url,coalesce(v.images,'{}'),coalesce(v.tags,'{}'),coalesce(v.target_groups,'{}'),v.safety_gated,null,
 jsonb_build_object('identity',jsonb_build_object('source','directory_entity_repair','venue_id',v.id,'at',now()))
from _entity_nonvenues n join public.venues v on v.id=n.id where n.organization_created;

-- Preserve exact historical staging receipts in a reversible snapshot. Reuse
-- one source identity in the proper pipeline so future syncs update that party.
create temp table _entity_staging on commit drop as
select distinct on(st.source_name,st.source_entity_id) st.id,n.id venue_id,
 n.kind,n.organization_id,to_jsonb(st) before_row,
 (st.normalized_data-'category')||jsonb_build_object('entityType',case when n.kind='organization' then 'organization' else 'event' end,
 'metadata',coalesce(st.normalized_data->'metadata','{}')||jsonb_build_object('entity_type_repair','directory_entity_repair')||
  case when n.kind='organization' then jsonb_build_object('roles',jsonb_build_array(case when n.before_row->>'description' ~* '\mevents? production company\M' then 'organizer' else 'community' end))
  else jsonb_build_object('import_note','Undated event series requires occurrence review; no dates inferred.') end) normalized,
 (select (array_agg(distinct es.event_id))[1] from public.event_sources es where es.source_slug=st.source_name and es.source_entity_id=st.source_entity_id
  having count(distinct es.event_id)=1) event_id
from _entity_nonvenues n join _entity_sources s on s.venue_id=n.id
join public.ingestion_staging st on st.source_name=s.source_slug and st.source_entity_id=s.source_entity_id
 and st.target_table='venues'
where not exists(select 1 from public.ingestion_staging proper where proper.source_name=st.source_name
 and proper.source_entity_id=st.source_entity_id and proper.target_table=case when n.kind='organization' then 'organizations' else 'events' end)
order by st.source_name,st.source_entity_id,(st.disposition in('inserted','updated','committed')) desc,st.updated_at desc,st.id;

update public.ingestion_staging st set
 target_table=case when fix.kind='organization' then 'organizations' else 'events' end,
 entity_type=case when fix.kind='organization' then 'organization' else 'event' end,
 normalized_data=fix.normalized,payload_hash=encode(extensions.digest(fix.normalized::text,'sha256'),'hex'),
 target_record_id=case when fix.kind='organization' then fix.organization_id else fix.event_id end,
 dedup_match_id=case when fix.kind='organization' then fix.organization_id else fix.event_id end,
 dedup_match_table=case when fix.kind='organization' then 'organizations' else 'events' end,
 disposition=case when fix.kind='organization' then st.disposition else 'pending' end,
 review_status=case when fix.kind='organization' and st.disposition in('inserted','updated','committed') then st.review_status else 'pending_review' end,
 ai_validation_status=case when fix.kind='organization' and st.disposition in('inserted','updated','committed') then st.ai_validation_status else 'needs_review' end,
 enriched_data=coalesce(st.enriched_data,'{}')||jsonb_build_object('directory_entity_repair',jsonb_build_object('at',now(),'before',fix.before_row)),
 updated_at=now()
from _entity_staging fix where fix.id=st.id;

-- Existing correctly routed staging also adopts the resolved source identity.
update public.ingestion_staging st set target_record_id=n.organization_id,dedup_match_id=n.organization_id,dedup_match_table='organizations',
 enriched_data=coalesce(st.enriched_data,'{}')||jsonb_build_object('directory_entity_repair',jsonb_build_object('at',now(),'before',to_jsonb(st))),updated_at=now()
from _entity_nonvenues n join _entity_sources s on s.venue_id=n.id
where n.kind='organization' and st.target_table='organizations' and st.source_name=s.source_slug and st.source_entity_id=s.source_entity_id
 and st.target_record_id is null;

-- Save links before detaching false physical hosts. No occurrence is deleted,
-- rescheduled or assigned to a guessed host. The new link guard prevents drift.
create temp table _entity_events on commit drop as
select e.id,e.venue_id,to_jsonb(e) before_row from public.events e
where e.venue_id in(select id from _entity_nonvenues)
 or exists(select 1 from public.venues v where v.id=e.venue_id
  and v.enrichment_status#>>'{nonvenue_candidate,status}'='confirmed');
update public.events e set venue_id=null,
 enrichment_status=coalesce(e.enrichment_status,'{}')||jsonb_build_object('nonvenue_link_repair',
 jsonb_build_object('at',now(),'before',fix.before_row))
from _entity_events fix where fix.id=e.id;

update public.venues v set review_status='archived',seo_indexable=false,needs_attention=false,
 organization_id=coalesce(n.organization_id,v.organization_id),
 enrichment_status=coalesce(v.enrichment_status,'{}')||jsonb_build_object(
 'directory_entity_repair',jsonb_build_object('at',now(),'kind',n.kind,'before',n.before_row,
  'organization_id',n.organization_id,'organization_created',n.organization_created,'organization_before',n.organization_before,
  'sources',(select jsonb_agg(to_jsonb(s)-'kind') from _entity_sources s where s.venue_id=n.id),
  'event_links',coalesce((select jsonb_agg(to_jsonb(e)) from _entity_events e where e.venue_id=n.id),'[]'::jsonb)),
 'nonvenue_candidate',coalesce(v.enrichment_status->'nonvenue_candidate','{}')||jsonb_build_object(
  'status','confirmed','reason','source_describes_'||n.kind,'source','source_review','decided_at',now(),
  'decided_by','internal','events_at_archive',0,'forced',false,
  'archived',coalesce(v.enrichment_status#>'{nonvenue_candidate,archived}',jsonb_build_object('review_status',v.review_status,'seo_indexable',v.seo_indexable))))
from _entity_nonvenues n where n.id=v.id;

update public.organizations o set
 roles=(select array_agg(distinct role order by role) from unnest(coalesce(o.roles,'{}')||(select array_agg(distinct case when n.kind='organization' and coalesce(n.before_row->>'description','') !~* '\mevents? production company\M' then 'community' else 'organizer' end) from _entity_nonvenues n where n.organization_id=o.id)) role
  where role<>'venue' or exists(select 1 from public.venues v where v.organization_id=o.id and v.duplicate_of_id is null and v.review_status<>'archived')),
 primary_venue_id=case when exists(select 1 from public.venues v where v.id=o.primary_venue_id and v.duplicate_of_id is null and v.review_status<>'archived') then o.primary_venue_id
  else (select v.id from public.venues v where v.organization_id=o.id and v.duplicate_of_id is null and v.review_status='approved' and v.closed_at is null order by v.created_at,v.id limit 1) end,
 field_provenance=coalesce(o.field_provenance,'{}')||jsonb_build_object('directory_entity_repair',
  jsonb_build_object('at',now(),'venues',(select jsonb_agg(n.id) from _entity_nonvenues n where n.organization_id=o.id)))||
  case when o.field_provenance ? 'gayout' then '{}'::jsonb else coalesce((
   select jsonb_build_object('gayout',jsonb_build_object('source_id',s.source_entity_id,'url',s.source_url))
   from _entity_nonvenues n join _entity_sources s on s.venue_id=n.id and s.source_slug='gayout' where n.organization_id=o.id order by s.id limit 1),'{}') end,
 updated_at=now()
where o.id in(select organization_id from _entity_nonvenues where organization_id is not null);

-- Fixed-address organization listings still need a physical-location decision.
-- Keep publication state and actual facilities; place evidence on the CMS record.
update public.venues v set needs_attention=true,
 enrichment_status=coalesce(v.enrichment_status,'{}')||jsonb_build_object('entity_type_review',
 jsonb_build_object('status','review','reason','organization_source_requires_physical_location_evidence','at',now(),
 'sources',(select jsonb_agg(to_jsonb(s)-'kind') from _entity_sources s where s.venue_id=v.id and s.kind='organization')))
where v.duplicate_of_id is null and v.review_status<>'archived'
 and exists(select 1 from _entity_sources s where s.venue_id=v.id and s.kind='organization')
 and not exists(select 1 from _entity_nonvenues n where n.id=v.id)
 and (coalesce(v.name,'')||' '||coalesce(v.description,'')||' '||coalesce(v.address,'')) !~* 'cent[erou]|zentrum|health|clinic|check.?point|shelter|maison|casa|huis|haus|house|library|biblioth|museum|theat|caf[eé]|book|libr[ea]|space|hub|sauna|therapy|counselling|testing|cegidd|hospital|aids.?hilfe|aidshilfe|refuge|raum|office|church|cathedral|centrum|centru|centro|kulturhaus|kultursenter|keskus|huset|dům světla|pride place|the proud trust';

update public.venues v set needs_attention=true,
 enrichment_status=coalesce(v.enrichment_status,'{}')||jsonb_build_object('entity_type_review',
 jsonb_build_object('status','review','reason','event_source_conflicts_with_other_venue_sources','at',now(),
 'sources',(select jsonb_agg(to_jsonb(s)-'kind') from _entity_sources s where s.venue_id=v.id and s.kind in('event','event_series'))))
where v.duplicate_of_id is null and v.review_status<>'archived'
 and coalesce(v.enrichment_status#>>'{nonvenue_candidate,status}','')<>'rejected'
 and exists(select 1 from _entity_sources s where s.venue_id=v.id and s.kind in('event','event_series'));

-- Reevaluate queued work, including attempts that change only validation state.
update public.ingestion_staging set ai_validation_status=ai_validation_status
where target_table='venues' and disposition in('pending','approved')
 and source_name in('gayout','queer-connect','lavenderatlas','spartacus');

do $verify$
begin
 if exists(select 1 from _entity_nonvenues n join public.venues v on v.id=n.id where v.review_status<>'archived' or v.seo_indexable) then
  raise exception 'Nonvenue copies remain published'; end if;
 if exists(select 1 from _entity_nonvenues n left join public.organizations o on o.id=n.organization_id where n.kind='organization' and o.id is null) then
  raise exception 'Organization identity lost'; end if;
 if exists(select 1 from public.events e join public.venues v on v.id=e.venue_id where v.enrichment_status#>>'{nonvenue_candidate,status}'='confirmed') then
  raise exception 'Confirmed nonvenue remains linked as physical host'; end if;
 raise notice 'Directory entity repair: % organizations, % event listings, % event links, % staging identities',
  (select count(*) from _entity_nonvenues where kind='organization'),(select count(*) from _entity_nonvenues where kind in('event','event_series')),
  (select count(*) from _entity_events),(select count(*) from _entity_staging);
end $verify$;
