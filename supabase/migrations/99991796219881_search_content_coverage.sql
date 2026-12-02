-- Complete the existing search corpus without using crawler eligibility as publication.
select pg_advisory_xact_lock(hashtext('search_reindex_drain'));

create or replace function public.search_documents_index_hotels(p_id uuid default null)
returns void language plpgsql security definer
set search_path = public, extensions, pg_temp set plan_cache_mode = force_custom_plan
as $fn$
begin
 insert into public.search_documents
 (doc_id,entity_type,entity_id,title,description,search_tsv,facets,geog,
  liveness_status,is_featured,slug,image_url,city,country,updated_at)
 select 'hotel:'||h.id,'hotel',h.id,h.name,h.description,
   setweight(to_tsvector('simple',unaccent(coalesce(h.name,''))),'A')
   || setweight(to_tsvector('simple',unaccent(concat_ws(' ',h.city,h.country,h.hotel_type))),'B')
   || setweight(to_tsvector('simple',unaccent(coalesce(h.description,''))),'D')
   || public.i18n_to_tsv(h.name_i18n,'A') || public.i18n_to_tsv(h.description_i18n,'D'),
   jsonb_strip_nulls(jsonb_build_object('category',h.hotel_type,'tags',to_jsonb(h.tags),
     'amenities',to_jsonb(h.amenities),'price_range',h.price_range)),
   case when h.latitude is not null and h.longitude is not null
     then st_setsrid(st_makepoint(h.longitude,h.latitude),4326)::geography end,
   coalesce(h.liveness_status,'unknown'),coalesce(h.featured,false),h.slug,h.images[1],
   h.city,h.country,now()
 from public.hotels h
 where h.duplicate_of_id is null and h.archived_at is null and (p_id is null or h.id=p_id)
 on conflict(entity_type,entity_id) do update set
 title=excluded.title,description=excluded.description,search_tsv=excluded.search_tsv,
 facets=excluded.facets,geog=excluded.geog,liveness_status=excluded.liveness_status,
 is_featured=excluded.is_featured,slug=excluded.slug,image_url=excluded.image_url,
 city=excluded.city,country=excluded.country,updated_at=now();
end $fn$;

create or replace function public.search_documents_index_festivals(p_id uuid default null)
returns void language plpgsql security definer
set search_path = public, extensions, pg_temp set plan_cache_mode = force_custom_plan
as $fn$
begin
 insert into public.search_documents
 (doc_id,entity_type,entity_id,title,description,search_tsv,facets,geog,
  liveness_status,is_featured,start_date,end_date,slug,image_url,city,country,updated_at)
 select 'festival:'||f.id,'festival',f.id,f.name,f.description,
   setweight(to_tsvector('simple',unaccent(coalesce(f.name,''))),'A')
   || setweight(to_tsvector('simple',unaccent(concat_ws(' ',f.city,f.country,f.festival_type))),'B')
   || setweight(to_tsvector('simple',unaccent(coalesce(f.description,''))),'D'),
   jsonb_strip_nulls(jsonb_build_object('category',f.festival_type,'tags',to_jsonb(f.tags))),
   case when f.latitude is not null and f.longitude is not null
     then st_setsrid(st_makepoint(f.longitude,f.latitude),4326)::geography end,
   'live',coalesce(f.featured,false),f.start_date,f.end_date,f.slug,f.images[1],
   f.city,f.country,now()
 from public.festivals f
 where f.listed and f.merged_into_id is null and (p_id is null or f.id=p_id)
 on conflict(entity_type,entity_id) do update set
 title=excluded.title,description=excluded.description,search_tsv=excluded.search_tsv,
 facets=excluded.facets,geog=excluded.geog,liveness_status=excluded.liveness_status,
 is_featured=excluded.is_featured,start_date=excluded.start_date,end_date=excluded.end_date,
 slug=excluded.slug,image_url=excluded.image_url,city=excluded.city,country=excluded.country,updated_at=now();
end $fn$;

revoke all on function public.search_documents_index_hotels(uuid) from public,anon,authenticated;
revoke all on function public.search_documents_index_festivals(uuid) from public,anon,authenticated;
grant execute on function public.search_documents_index_hotels(uuid) to service_role;
grant execute on function public.search_documents_index_festivals(uuid) to service_role;

-- Patch the live functions in place, preserving their existing planner/security settings.
do $patch$
declare d text;
begin
 select pg_get_functiondef('public.search_documents_index_events(uuid)'::regprocedure) into d;
 if position('and coalesce(e.seo_indexable, true)' in d)>0 then
   execute replace(d,'and coalesce(e.seo_indexable, true)',
     'and coalesce(e.review_status, ''approved'') not in (''rejected'', ''archived'', ''pending_review'')');
 elsif position('coalesce(e.review_status, ''approved'') not in' in d)=0 then
   raise exception 'Unexpected event index eligibility';
 end if;

 select pg_get_functiondef('public.search_documents_index_cultural_nodes(uuid)'::regprocedure) into d;
 if position('and n.artifact_kind in (''historic_symbol'', ''flag'')' in d)=0 then
   if position('and n.sensitivity = ''standard''' in d)=0 then raise exception 'Unexpected cultural eligibility'; end if;
   execute replace(d,'and n.sensitivity = ''standard''',
     'and n.sensitivity = ''standard'' and n.artifact_kind in (''historic_symbol'', ''flag'')');
 end if;

 select pg_get_functiondef('public.set_search_document_safety_gated()'::regprocedure) into d;
 if position('when ''hotel''' in d)=0 then
   if position('else false' in d)=0 then raise exception 'Unexpected safety trigger'; end if;
   execute replace(d,'else false',
     'when ''hotel'' then coalesce((select safety_gated from public.hotels where id=new.entity_id),false)
      when ''festival'' then coalesce((select public.location_is_high_risk(country_id,city_id) from public.festivals where id=new.entity_id),false)
      else false');
 end if;

 select pg_get_functiondef('public.search_reindex_drain(integer)'::regprocedure) into d;
 if position('when ''landmark''' in d)=0 then
   if position('else null;' in d)=0 then raise exception 'Unexpected search drain'; end if;
   d:=replace(d,'else null;',
     'when ''landmark'' then perform public.search_documents_index_landmarks(r.entity_id);
      when ''cultural_node'' then perform public.search_documents_index_cultural_nodes(r.entity_id);
      when ''hotel'' then perform public.search_documents_index_hotels(r.entity_id);
      when ''festival'' then perform public.search_documents_index_festivals(r.entity_id);
      else raise exception ''Unsupported search entity type: %'', r.entity_type;');
   execute d;
 end if;

 select pg_get_functiondef('public.search_documents_rebuild()'::regprocedure) into d;
 if position('search_documents_index_hotels' in d)=0 then
   if position('perform public.search_documents_index_guides(null);' in d)=0 then raise exception 'Unexpected rebuild'; end if;
   execute replace(d,'perform public.search_documents_index_guides(null);',
     'perform public.search_documents_index_guides(null);
      perform public.search_documents_index_hotels(null);
      perform public.search_documents_index_festivals(null);
      perform public.search_documents_index_landmarks(null);
      perform public.search_documents_index_cultural_nodes(null);');
 end if;
end $patch$;

drop trigger if exists trg_search_documents_hotel on public.hotels;
create trigger trg_search_documents_hotel after insert or delete or update on public.hotels
for each row execute function public.search_documents_sync('hotel');
drop trigger if exists trg_search_documents_festival on public.festivals;
create trigger trg_search_documents_festival after insert or delete or update on public.festivals
for each row execute function public.search_documents_sync('festival');

-- Preserve the existing changed-value predicates while adding missing eligibility columns.
do $triggers$
declare d text;
begin
 select pg_get_triggerdef(oid) into d from pg_trigger
 where tgrelid='public.marketplace_listings'::regclass and tgname='trg_search_documents_marketplace_upd';
 if d is null then raise exception 'Marketplace search trigger missing'; end if;
 if position('UPDATE OF content_rating,' in d)=0 then
   execute 'drop trigger trg_search_documents_marketplace_upd on public.marketplace_listings';
   execute replace(replace(d,'UPDATE OF ','UPDATE OF content_rating, '),
     'WHEN (','WHEN ((old.content_rating IS DISTINCT FROM new.content_rating) OR ');
 end if;
 select pg_get_triggerdef(oid) into d from pg_trigger
 where tgrelid='public.events'::regclass and tgname='trg_search_documents_event_upd';
 if d is null then raise exception 'Event search trigger missing'; end if;
 if position('UPDATE OF review_status,' in d)=0 then
   execute 'drop trigger trg_search_documents_event_upd on public.events';
   execute replace(replace(d,'UPDATE OF ','UPDATE OF review_status, '),
     'WHEN (','WHEN ((old.review_status IS DISTINCT FROM new.review_status) OR ');
 end if;
end $triggers$;

-- Rating restrictions take effect immediately even while a backfill occupies the queue.
do $rating$
declare d text;
begin
 select pg_get_functiondef('public.search_documents_sync()'::regprocedure) into d;
 if position('new.content_rating' in d)=0 then
   if position(E'begin\n  begin\n' in d)=0 then raise exception 'Unexpected search sync trigger'; end if;
   execute replace(d,E'begin\n  begin\n',
     E'begin\n  if tg_argv[0]=''marketplace'' and tg_op=''UPDATE'' then\n'
     || E'    if coalesce(new.content_rating,''sfw'') not in (''sfw'',''suggestive'') then\n'
     || E'      delete from public.search_documents where entity_type=''marketplace'' and entity_id=new.id;\n'
     || E'    end if;\n  end if;\n  begin\n');
 end if;
end $rating$;

-- Small keyword backfill. Existing bounded drain supplies vector work afterwards.
-- Only pause the vector-copy trigger; safety gating stays active.
alter table public.search_documents disable trigger trg_sd_pull_embedding;
select public.search_documents_index_hotels();
select public.search_documents_index_festivals();
select public.search_documents_index_cultural_nodes();
do $events$
declare r record;
begin
 for r in select id from public.events where duplicate_of_id is null
   and status='active' and not seo_indexable
 loop
   delete from public.search_documents where entity_type='event' and entity_id=r.id;
   perform public.search_documents_index_events(r.id);
 end loop;
end $events$;
alter table public.search_documents enable trigger trg_sd_pull_embedding;
delete from public.search_documents d using public.cultural_nodes n
where d.entity_type='cultural_node' and d.entity_id=n.id and n.artifact_kind='wayfinding_concept';

insert into public.search_reindex_queue(entity_type,entity_id)
select d.entity_type,d.entity_id from public.search_documents d
where (d.entity_type in ('hotel','festival','cultural_node')
  or (d.entity_type='event' and exists (
    select 1 from public.events e where e.id=d.entity_id and not e.seo_indexable
  )))
  and not exists(select 1 from public.search_reindex_queue q where q.entity_type=d.entity_type and q.entity_id=d.entity_id);
