-- 2,570 open reviews asked which venue an upcoming event belongs to, for only 396 places. Most were in the
-- catalogue under the same name: link_event_venues() links an exact name only within 500 m, and imported
-- events often carry the city centre as their position ("Eagle NYC", 554 W 28th St, on both sides).
--
-- This links on evidence that does not depend on the position: same city, and
--   the same name plus the same street address or the same website, or
--   one name containing the other plus the same address AND the same website ("Crush Bar, Washington D.C").
-- Exactly one venue may fit. Different house numbers, an earlier human decision, a hold, or a second event
-- with the same title and time at that venue leave the case to a person. Measured on 2026-12-26: 1,889
-- events by name, none ambiguous, the furthest 13 km from the stored city-centre position.
create or replace function api_private.event_venue_address_matches(p_limit integer)
returns table(event_id uuid,venue_id uuid,basis text) language sql stable security definer set search_path to '' as $$
 with e as materialized (
  select e.id,e.title,e.start_date,e.city_id,e.country_id,public.normalize_name(e.venue_name) nm,public.dedup_despace(e.venue_name) ds,
   public.dedup_house_number(e.address) house,nullif(public.dedup_street_key(e.address),'') street,
   regexp_replace(lower(substring(coalesce(e.website,'') from '^https?://([^/?#:]+)')),'^www\.','') site
  from public.review_queue r join public.events e on e.id=r.entity_id
  where r.review_type='venue_link_candidate' and r.entity_type='event' and r.status='pending'
   and r.resolved_by is null and not (coalesce(r.details,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'])
   and coalesce(r.details->>'hard_blocker','false')<>'true'
   and not exists(select 1 from public.review_queue h where h.entity_type='event' and h.entity_id=e.id
    and h.review_type='venue_link_candidate' and h.resolved_by is not null)
   and e.venue_id is null and e.city_id is not null and e.duplicate_of_id is null and e.is_public and e.location_kind='venue'
   and coalesce(e.status,'active') not in ('archived','cancelled') and nullif(btrim(e.venue_name),'') is not null
   and not api_private.event_has_accepted_location_review(e.id)
   and not api_private.event_has_verified_nonfixed_location(e.id,e.field_provenance)
   and not api_private.event_source_lists_multiple_venues(e.id,e.data_source,e.external_id,e.venue_name,e.address)
   and api_private.event_location_label_kind(e.venue_name,e.address,e.city_id,e.country_id) is null),
 v as materialized (
  select v.id,v.city_id,v.country_id,coalesce(v.name_normalized,public.normalize_name(v.name)) nm,public.dedup_despace(v.name) ds,
   public.dedup_house_number(v.address) house,nullif(public.dedup_street_key(v.address),'') street,
   nullif(regexp_replace(lower(coalesce(v.website_domain,'')),'^www\.',''),'') site
  from public.venues v where v.city_id in (select city_id from e) and v.duplicate_of_id is null and v.closed_at is null
   and coalesce(v.closure_status,'open')='open' and v.review_status='approved'),
 pair as (
  select e.*,v.id vid,(e.nm=v.nm or e.ds=v.ds) same_name,coalesce(e.house=v.house and e.street=v.street,false) same_address,
   coalesce(e.site=v.site,false) same_site
  from e join v on v.city_id=e.city_id and (e.country_id is null or v.country_id=e.country_id)
   and (e.house is null or v.house is null or e.house=v.house)
   and (e.nm=v.nm or e.ds=v.ds or (length(e.ds)>=4 and length(v.ds)>=4 and (position(v.ds in e.ds)>0 or position(e.ds in v.ds)>0)))),
 hit as (
  select p.*,case when same_name then 1 else 2 end rank from pair p
  where (same_name and (same_address or same_site)) or (same_address and same_site)),
 best as (select h.*,min(rank) over(partition by id) best,count(*) over(partition by id,rank) n from hit h)
 select b.id,b.vid,case when not same_name then 'similar_name_address_website' when same_address then 'name_address' else 'name_website' end
 from best b where b.rank=b.best and b.n=1
  and not exists(select 1 from public.events o where o.venue_id=b.vid and o.start_date=b.start_date and o.id<>b.id
   and lower(btrim(o.title))=lower(btrim(b.title)) and o.duplicate_of_id is null and o.status<>'archived')
  and not exists(select 1 from best s where s.vid=b.vid and s.id<b.id and s.start_date=b.start_date and lower(btrim(s.title))=lower(btrim(b.title)))
 order by b.start_date,b.id limit greatest(0,least(p_limit,500))
$$;
revoke all on function api_private.event_venue_address_matches(integer) from public,anon,authenticated;
grant execute on function api_private.event_venue_address_matches(integer) to service_role;

create or replace function api_private.run_event_venue_address_link(p_limit integer default 200,p_dry_run boolean default false)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_matches jsonb; v_linked int:=0;
begin
 perform public.assert_admin_or_internal();
 if not pg_try_advisory_xact_lock(hashtext('event_venue_address_link')) then return jsonb_build_object('skipped','already_running');end if;
 perform set_config('app.actor','system:event-venue-address-link',true);
 select coalesce(jsonb_agg(to_jsonb(m)),'[]') into v_matches from api_private.event_venue_address_matches(p_limit) m;
 if p_dry_run then
  return jsonb_build_object('dry_run',true,'matches',jsonb_array_length(v_matches),
   'by_basis',(select jsonb_object_agg(b,n) from (select m->>'basis' b,count(*) n from jsonb_array_elements(v_matches) m group by 1) x));end if;
 create temp table if not exists _event_venue_linked(event_id uuid,venue_id uuid) on commit drop;
 truncate _event_venue_linked;
 with locked as (
  select e.id,(m->>'venue_id')::uuid venue_id,m->>'basis' basis from jsonb_array_elements(v_matches) m
  join public.events e on e.id=(m->>'event_id')::uuid where e.venue_id is null order by e.id for update of e skip locked),
 upd as (
  update public.events e set venue_id=l.venue_id,field_provenance=coalesce(e.field_provenance,'{}')||jsonb_build_object('venue_id',
   jsonb_build_object('value',l.venue_id,'source','venue_address_match','basis',l.basis,'confidence',0.95,'linked_at',now()))
  from locked l where e.id=l.id returning e.id,e.venue_id)
 insert into _event_venue_linked select id,upd.venue_id from upd where upd.venue_id is not null;
 get diagnostics v_linked=row_count;
 update public.review_queue r set status='resolved',resolved_at=now(),details=coalesce(r.details,'{}')||
  jsonb_build_object('resolution','venue_linked','venue_id',l.venue_id,'resolved_automatically',true)
 from _event_venue_linked l where r.entity_id=l.event_id and r.entity_type='event' and r.review_type='venue_link_candidate' and r.status='pending';
 update public.event_quality_issues i set status='resolved',resolution='venue_linked',resolved_at=now()
 from _event_venue_linked l where i.event_id=l.event_id and i.issue_code='NAMED_VENUE_UNLINKED' and i.status='open';
 return jsonb_build_object('matches',jsonb_array_length(v_matches),'linked',v_linked);
end $$;
revoke all on function api_private.run_event_venue_address_link(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.run_event_venue_address_link(integer,boolean) to service_role;

insert into public.admin_automations(slug,name,description,enabled,trigger,schedule,action,conditions,managed_by)
values('event_venue_address_link','Event venue link by address','Links upcoming events to a catalogue venue in the same city with the same name and the same address or website. Everything else stays in review.',
 true,'{"type":"schedule"}','8-59/15 * * * *',jsonb_build_object('type','rpc','fn','run_event_venue_address_link','jobname','event_venue_address_link',
  'command','set statement_timeout=''170s''; select api_private.run_event_venue_address_link(200,false);'),'{}','system')
on conflict (slug) do nothing;
select cron.schedule('event_venue_address_link','8-59/15 * * * *','set statement_timeout=''170s''; select api_private.run_event_venue_address_link(200,false);');
