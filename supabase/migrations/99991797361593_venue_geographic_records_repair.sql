-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991797361593 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Source-confirmed areas are destinations, not physical venues.
-- Keep source rows and undo snapshots; never infer a venue from its place name.
set local lock_timeout = '5s';
set local statement_timeout = '120s';
select set_config('app.actor', 'migration:venue_geographic_records_repair', true);

create temp table _geographic_sources on commit drop as
select s.id, s.venue_id
from public.venue_sources s
where s.source_slug in ('wikipedia','lavenderatlas')
 and api_private.source_record_is_geographic_area(s.source_slug,s.payload->'raw');
create index on _geographic_sources(id);
create index on _geographic_sources(venue_id);
analyze _geographic_sources;

create temp table _geographic_venues on commit drop as
select distinct v.id, 'source_describes_geographic_area'::text reason
from public.venues v join _geographic_sources s on s.venue_id=v.id
where v.duplicate_of_id is null and v.review_status <> 'archived'
 and v.category in ('other','outdoor')
 and coalesce(v.enrichment_status#>>'{nonvenue_candidate,status}','') <> 'rejected'
 -- A district source may have been merged into a real business. Preserve it
 -- whenever another source asserts a different entity.
 and not exists(select 1 from public.venue_sources x where x.venue_id=v.id
  and not exists(select 1 from _geographic_sources g where g.id=x.id));

create unique index on _geographic_venues(id);
analyze _geographic_venues;

with sparse as materialized (
 select v.id,v.name_normalized from public.venues v
 where v.duplicate_of_id is null and v.review_status<>'archived' and v.category='other'
  and v.name_normalized <> ''
  and nullif(btrim(v.address),'') is null and nullif(btrim(v.website),'') is null
  and nullif(btrim(v.phone),'') is null and nullif(btrim(v.email),'') is null
  and nullif(btrim(v.description),'') is null and coalesce(cardinality(v.tags),0)=0
  and coalesce(v.enrichment_status#>>'{nonvenue_candidate,status}','') not in ('rejected','confirmed')
)
insert into _geographic_venues
select distinct v.id,'matches_country_name'
from sparse v join public.countries c on c.name_normalized=v.name_normalized
where not exists(select 1 from _geographic_venues g where g.id=v.id);
analyze _geographic_venues;

-- Event locality labels and city/country links remain intact. Snapshot every
-- previous link before removing a false physical-venue relationship.
create temp table _geographic_events on commit drop as
select e.id, e.venue_id, to_jsonb(e) before_row
from public.events e join _geographic_venues g on g.id=e.venue_id;

update public.events e set venue_id=null
from _geographic_events previous where e.id=previous.id and e.venue_id=previous.venue_id;

do $event_guard$
begin
 if exists(select 1 from public.events e join _geographic_venues g on g.id=e.venue_id) then
  raise exception 'Re-point geographic event links before archiving';
 end if;
end $event_guard$;

update public.venues v
set review_status='archived',seo_indexable=false,needs_attention=false,
 enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb)
 || jsonb_build_object('geographic_venue_repair',
  jsonb_build_object('at',now(),'reason',g.reason,
   'before',jsonb_build_object('review_status',v.review_status,
    'seo_indexable',v.seo_indexable,'needs_attention',v.needs_attention),
   'event_links',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'before',e.before_row))
    from _geographic_events e where e.venue_id=v.id),'[]'::jsonb)),
  'nonvenue_candidate',coalesce(v.enrichment_status->'nonvenue_candidate','{}'::jsonb)
   || jsonb_build_object('status','confirmed','reason',g.reason,'source','source_review',
    'decided_at',now(),'decided_by','internal',
    'note','Source-reviewed geographic area, not a physical venue. Destination and source records preserved. Batch: venue_geographic_records_repair.',
    'events_at_archive',0,'forced',false,
    'archived',coalesce(v.enrichment_status#>'{nonvenue_candidate,archived}',
     jsonb_build_object('review_status',v.review_status,'seo_indexable',v.seo_indexable))))
from _geographic_venues g where g.id=v.id;

-- Earlier import writers reapproved 141 confirmed non-venues. Restore those
-- prior decisions without overwriting their original restore snapshots.
create temp table _confirmed_nonvenue_drift on commit drop as
select id,review_status,seo_indexable from public.venues
where enrichment_status#>>'{nonvenue_candidate,status}'='confirmed'
 and (review_status is distinct from 'archived' or seo_indexable);

do $drift$
begin
 if exists(select 1 from _confirmed_nonvenue_drift d join public.events e on e.venue_id=d.id
  where e.duplicate_of_id is null and coalesce(e.status,'')<>'archived') then
  raise exception 'Confirmed nonvenue drift still has live event links; review before archiving';
 end if;
end $drift$;

update public.venues v set review_status='archived',seo_indexable=false,
 enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb)
  || jsonb_build_object('nonvenue_publication_repair',jsonb_build_object('at',now(),
    'before',to_jsonb(d)-'id'))
from _confirmed_nonvenue_drift d where v.id=d.id;

-- Pending source work cannot recreate the copies just archived. Historical
-- successful commit receipts remain unchanged.
update public.ingestion_staging s set raw_data=s.raw_data
where s.target_table='venues' and s.disposition='pending'
 and s.source_name in ('wikipedia','lavenderatlas')
 and api_private.source_record_is_geographic_area(s.source_name,s.raw_data);

do $verify$
declare changed integer; drift integer; detached integer;
begin
 if exists(select 1 from _geographic_venues g join public.venues v using(id)
  where v.review_status<>'archived' or v.seo_indexable
   or v.enrichment_status#>>'{nonvenue_candidate,status}' is distinct from 'confirmed') then
  raise exception 'A geographic venue remains published';
 end if;
 if exists(select 1 from public.events e join _geographic_venues g on g.id=e.venue_id) then
  raise exception 'An event still references a geographic venue';
 end if;
 if exists(select 1 from _geographic_events previous join public.events e using(id)
  where (to_jsonb(e)->'title',to_jsonb(e)->'start_date',to_jsonb(e)->'end_date',
   to_jsonb(e)->'venue_name',to_jsonb(e)->'city_id',to_jsonb(e)->'country_id',to_jsonb(e)->'address')
  is distinct from
  (previous.before_row->'title',previous.before_row->'start_date',previous.before_row->'end_date',
   previous.before_row->'venue_name',previous.before_row->'city_id',previous.before_row->'country_id',
   previous.before_row->'address')) then
  raise exception 'Event date, title or locality changed';
 end if;
 if exists(select 1 from public.venues
  where enrichment_status#>>'{nonvenue_candidate,status}'='confirmed'
   and (review_status is distinct from 'archived' or seo_indexable)) then
  raise exception 'Confirmed nonvenue publication drift remains';
 end if;
 select count(*) into changed from _geographic_venues;
 select count(*) into drift from _confirmed_nonvenue_drift;
 select count(*) into detached from _geographic_events;
 raise notice 'Geographic venue repair: % archived, % prior archives restored, % false event links detached',
  changed,drift,detached;
end $verify$;
;

