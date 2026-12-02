create schema extensions;
create extension unaccent with schema extensions;
create domain extensions.geography as text;
create function extensions.st_makepoint(double precision,double precision) returns text language sql as $$select 'point'::text$$;
create function extensions.st_setsrid(text,integer) returns text language sql as $$select $1$$;
create role anon;
create role authenticated;
create role service_role;
create table search_documents(
 doc_id text primary key,entity_type text,entity_id uuid,title text,description text,
 search_tsv tsvector,facets jsonb,geog extensions.geography,trust_score smallint,
 liveness_status text,is_featured boolean,quality_score smallint,closed_at timestamptz,
 start_date timestamptz,end_date timestamptz,is_free boolean,price_min numeric,price_max numeric,
 slug text,image_url text,city text,country text,content_language text,updated_at timestamptz,
 safety_gated boolean default false,unique(entity_type,entity_id)
);
create table events(
 id uuid primary key default gen_random_uuid(),title text,description text,venue_name text,
 city text,country text,event_type text,title_i18n jsonb,description_i18n jsonb,
 is_featured boolean,is_free boolean,tags text[],target_groups text[],accessibility_attributes text[],
 latitude double precision,longitude double precision,trust_score smallint,liveness_status text,
 quality_score smallint,start_date timestamptz,end_date timestamptz,price_min numeric,price_max numeric,
 slug text,logo_url text,images text[],content_language text,duplicate_of_id uuid,
 status text default 'active',seo_indexable boolean default false,review_status text default 'approved',
 safety_gated boolean default false
);
create table content_embeddings(content_type text,content_id uuid,embedding text);
create function i18n_to_tsv(jsonb,text) returns tsvector language sql as $$select to_tsvector('simple',coalesce($1::text,''))$$;
create table hotels(
 id uuid primary key default gen_random_uuid(),name text,description text,city text,country text,
 hotel_type text,name_i18n jsonb,description_i18n jsonb,tags text[],amenities text[],price_range integer,
 latitude double precision,longitude double precision,liveness_status text,featured boolean,slug text,
 images text[],duplicate_of_id uuid,archived_at timestamptz,safety_gated boolean default false
);
create table festivals(
 id uuid primary key default gen_random_uuid(),name text,description text,city text,country text,
 festival_type text,tags text[],latitude double precision,longitude double precision,
 featured boolean,start_date timestamptz,end_date timestamptz,slug text,images text[],listed boolean default true,
 merged_into_id uuid,city_id uuid,country_id uuid
);
create function location_is_high_risk(uuid,uuid) returns boolean language sql as $$select $1 is not null$$;
create table cultural_nodes(
 id uuid primary key default gen_random_uuid(),name text,description text,era_label text,slug text,
 artifact_kind text,status text default 'published',sensitivity text default 'standard',node_kind text default 'artifact'
);
create table marketplace_listings(id uuid primary key default gen_random_uuid(),title text,content_rating text);
create table landmarks(id uuid primary key default gen_random_uuid(),name text);
create table search_reindex_queue(
 id bigserial primary key,entity_type text,entity_id uuid,created_at timestamptz default now()
);
create table search_reindex_drain_stats(
 singleton boolean primary key,ran_at timestamptz,claimed integer,reindexed integer,failed integer,gc integer,
 remaining integer,total_claimed bigint,total_failed bigint,elapsed_ms integer,stopped_for_budget boolean,
 oldest_pending_seconds integer,total_budget_stops bigint
);
CREATE OR REPLACE FUNCTION public.search_documents_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  begin
    insert into public.search_reindex_queue (entity_type, entity_id)
    values (tg_argv[0], coalesce(new.id, old.id));
  exception when others then null;
  end;
  return coalesce(new, old);
end
$function$
;
create trigger trg_search_documents_marketplace_upd after update of title on marketplace_listings
for each row when(old.title is distinct from new.title) execute function search_documents_sync('marketplace');
create trigger trg_search_documents_event_upd after update of title on events
for each row when(old.title is distinct from new.title) execute function search_documents_sync('event');
create table vector_calls(doc_id text);
create function fixture_embedding() returns trigger language plpgsql as $$
begin insert into public.vector_calls values(new.doc_id); return new; end$$;
create trigger trg_sd_pull_embedding after insert on search_documents for each row execute function fixture_embedding();
create table venues(id uuid primary key,safety_gated boolean);
create table organizations(id uuid primary key,safety_gated boolean);
create table milestones(id uuid primary key,safety_gated boolean);
create table guides(id uuid primary key,safety_gated boolean);
create table queer_villages(id uuid primary key,safety_gated boolean);
create function public.search_documents_index_venues(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_countries(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_cities(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_news(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_personalities(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_tags(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_villages(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_groups(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_organizations(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_milestones(uuid default null) returns void language sql as $$select null::void$$;
create function public.search_documents_index_guides(uuid default null) returns void language sql as $$select null::void$$;
CREATE OR REPLACE FUNCTION public.search_documents_index_events(p_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET plan_cache_mode TO 'force_custom_plan'
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
begin

  insert into public.search_documents
    (doc_id, entity_type, entity_id, title, description, search_tsv, facets, geog,
     trust_score, liveness_status, is_featured, quality_score, closed_at,
     start_date, end_date, is_free, price_min, price_max,
     slug, image_url, city, country, content_language, updated_at)
  select
    'event:'||e.id, 'event', e.id, e.title, e.description,
       setweight(to_tsvector('simple', extensions.unaccent(coalesce(e.title,''))),'A')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(e.venue_name,''))),'B')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(e.city,''))),'B')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(e.event_type,''))),'B')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(e.description,''))),'D')
    || public.i18n_to_tsv(e.title_i18n,'A') || public.i18n_to_tsv(e.description_i18n,'D'),
    jsonb_strip_nulls(jsonb_build_object(
      'city', e.city, 'country', e.country, 'category', e.event_type,
      'event_type', e.event_type, 'is_featured', e.is_featured, 'is_free', e.is_free,
      'tags', to_jsonb(e.tags),
      'target_groups', to_jsonb(e.target_groups),
      'accessibility', to_jsonb(e.accessibility_attributes))),
    case when e.latitude is not null and e.longitude is not null
         then extensions.st_setsrid(extensions.st_makepoint(e.longitude::float8, e.latitude::float8),4326)::extensions.geography end,
    e.trust_score,
    coalesce(e.liveness_status, 'unknown'),
    coalesce(e.is_featured,false), e.quality_score, null::timestamptz,
    e.start_date, e.end_date, e.is_free, e.price_min, e.price_max,
    e.slug, coalesce(e.logo_url, e.images[1]), e.city, e.country, e.content_language, now()
  from public.events e
  left join public.content_embeddings ce on ce.content_type='event' and ce.content_id = e.id
  where e.duplicate_of_id is null
    and coalesce(e.status,'active') not in ('cancelled','completed')
    and coalesce(e.seo_indexable, true)
    and (p_id is null or e.id = p_id)
  on conflict (entity_type, entity_id) do update set title=excluded.title, description=excluded.description, search_tsv=excluded.search_tsv, facets=excluded.facets, geog=excluded.geog, trust_score=excluded.trust_score, liveness_status=excluded.liveness_status, is_featured=excluded.is_featured, quality_score=excluded.quality_score, closed_at=excluded.closed_at, start_date=excluded.start_date, end_date=excluded.end_date, is_free=excluded.is_free, price_min=excluded.price_min, price_max=excluded.price_max, slug=excluded.slug, image_url=excluded.image_url, city=excluded.city, country=excluded.country, content_language=excluded.content_language, updated_at=now();

end;
$function$
;
CREATE OR REPLACE FUNCTION public.search_documents_rebuild()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
begin
  delete from public.search_documents;
  perform public.search_documents_index_venues(null);
  perform public.search_documents_index_events(null);
  perform public.search_documents_index_cities(null);
  perform public.search_documents_index_countries(null);
  perform public.search_documents_index_news(null);
  perform public.search_documents_index_marketplace(null);
  perform public.search_documents_index_personalities(null);
  perform public.search_documents_index_tags(null);
  perform public.search_documents_index_villages(null);
  perform public.search_documents_index_groups(null);
  perform public.search_documents_index_organizations(null);
  perform public.search_documents_index_milestones(null);
  perform public.search_documents_index_guides(null);
end $function$
;
CREATE OR REPLACE FUNCTION public.search_reindex_drain(p_limit integer DEFAULT 1000)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  r record;
  v_started_at timestamptz := clock_timestamp();
  v_claimed integer := 0;
  v_done integer := 0;
  v_failed integer := 0;
  v_gc integer := 0;
  v_remaining integer := 0;
  v_elapsed_ms integer := 0;
  v_oldest_pending_seconds integer;
  v_stopped_for_budget boolean := false;
begin
  if not pg_try_advisory_xact_lock(hashtext('search_reindex_drain')) then
    return jsonb_build_object('skipped', true, 'reason', 'already_running');
  end if;

  loop
    exit when v_claimed >= least(greatest(coalesce(p_limit, 1), 1), 400);

    v_elapsed_ms := floor(extract(epoch from (clock_timestamp() - v_started_at)) * 1000)::integer;
    if v_elapsed_ms >= 75000 then
      v_stopped_for_budget := true;
      exit;
    end if;

    with target as (
      select entity_type, entity_id
      from public.search_reindex_queue
      order by id
      limit 1
      for update skip locked
    ), claimed as (
      delete from public.search_reindex_queue q
      using target t
      where q.entity_type = t.entity_type and q.entity_id = t.entity_id
      returning q.entity_type, q.entity_id
    )
    select entity_type, entity_id into r
    from claimed
    limit 1;

    exit when not found;
    v_claimed := v_claimed + 1;

    begin
      delete from public.search_documents
      where entity_type = r.entity_type and entity_id = r.entity_id;

      case r.entity_type
        when 'venue' then perform public.search_documents_index_venues(r.entity_id);
        when 'event' then perform public.search_documents_index_events(r.entity_id);
        when 'city' then perform public.search_documents_index_cities(r.entity_id);
        when 'country' then perform public.search_documents_index_countries(r.entity_id);
        when 'news' then perform public.search_documents_index_news(r.entity_id);
        when 'marketplace' then perform public.search_documents_index_marketplace(r.entity_id);
        when 'personality' then perform public.search_documents_index_personalities(r.entity_id);
        when 'tag' then perform public.search_documents_index_tags(r.entity_id);
        when 'queer_village' then perform public.search_documents_index_villages(r.entity_id);
        when 'group' then perform public.search_documents_index_groups(r.entity_id);
        when 'organization' then perform public.search_documents_index_organizations(r.entity_id);
        when 'milestone' then perform public.search_documents_index_milestones(r.entity_id);
        when 'guide' then perform public.search_documents_index_guides(r.entity_id);
        else null;
      end case;
      v_done := v_done + 1;
    exception when others then
      v_failed := v_failed + 1;
      insert into public.search_reindex_queue (entity_type, entity_id)
      values (r.entity_type, r.entity_id);
    end;
  end loop;

  with expired as materialized (
    select id from public.search_reindex_queue
    where created_at < now() - interval '7 days'
    order by created_at,id limit 500 for update skip locked
  )
  delete from public.search_reindex_queue q using expired e where q.id=e.id;
  get diagnostics v_gc = row_count;

  select count(*),
         extract(epoch from (now() - min(created_at)))::integer
  into v_remaining, v_oldest_pending_seconds
  from public.search_reindex_queue;

  v_elapsed_ms := floor(extract(epoch from (clock_timestamp() - v_started_at)) * 1000)::integer;

  insert into public.search_reindex_drain_stats as s (
    singleton, ran_at, claimed, reindexed, failed, gc, remaining,
    total_claimed, total_failed, elapsed_ms, stopped_for_budget,
    oldest_pending_seconds, total_budget_stops
  ) values (
    true, now(), v_claimed, v_done, v_failed, v_gc, v_remaining,
    v_claimed, v_failed, v_elapsed_ms, v_stopped_for_budget,
    v_oldest_pending_seconds, case when v_stopped_for_budget then 1 else 0 end
  )
  on conflict (singleton) do update
  set ran_at = excluded.ran_at,
      claimed = excluded.claimed,
      reindexed = excluded.reindexed,
      failed = excluded.failed,
      gc = excluded.gc,
      remaining = excluded.remaining,
      total_claimed = s.total_claimed + excluded.claimed,
      total_failed = s.total_failed + excluded.failed,
      elapsed_ms = excluded.elapsed_ms,
      stopped_for_budget = excluded.stopped_for_budget,
      oldest_pending_seconds = excluded.oldest_pending_seconds,
      total_budget_stops = s.total_budget_stops + excluded.total_budget_stops;

  return jsonb_build_object(
    'claimed', v_claimed,
    'reindexed', v_done,
    'failed', v_failed,
    'gc', v_gc,
    'remaining', v_remaining,
    'elapsed_ms', v_elapsed_ms,
    'stopped_for_budget', v_stopped_for_budget,
    'oldest_pending_seconds', v_oldest_pending_seconds
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.set_search_document_safety_gated()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.safety_gated := case new.entity_type
    when 'venue'        then coalesce((select safety_gated from public.venues        where id = new.entity_id), false)
    when 'event'        then coalesce((select safety_gated from public.events        where id = new.entity_id), false)
    when 'organization' then coalesce((select safety_gated from public.organizations where id = new.entity_id), false)
    when 'milestone'    then coalesce((select safety_gated from public.milestones    where id = new.entity_id), false)
    when 'guide'        then coalesce((select safety_gated from public.guides        where id = new.entity_id), false)
    when 'queer_village' then coalesce((select safety_gated from public.queer_villages where id = new.entity_id), false)
    else false
  end;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.search_documents_index_cultural_nodes(p_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET plan_cache_mode TO 'force_custom_plan'
 SET search_path TO ''
AS $function$
begin

  insert into public.search_documents (
    doc_id, entity_type, entity_id, title, description, search_tsv, facets,
    liveness_status, is_featured, slug, content_language, updated_at
  )
  select
    'cultural_node:' || n.id,
    'cultural_node',
    n.id,
    n.name,
    n.description,
       setweight(to_tsvector('simple', extensions.unaccent(coalesce(n.name, ''))), 'A')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(n.era_label, ''))), 'B')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(n.description, ''))), 'D'),
    jsonb_strip_nulls(jsonb_build_object(
      'category', n.artifact_kind,
      'node_kind', n.node_kind,
      'artifact_kind', n.artifact_kind,
      'era_label', n.era_label
    )),
    'live', false, n.slug, 'en', now()
  from public.cultural_nodes n
  where n.status = 'published'
    and n.sensitivity = 'standard'
    and (p_id is null or n.id = p_id)
  on conflict (entity_type, entity_id) do update set
    title = excluded.title,
    description = excluded.description,
    search_tsv = excluded.search_tsv,
    facets = excluded.facets,
    liveness_status = excluded.liveness_status,
    slug = excluded.slug,
    updated_at = now();

end;
$function$
;

create trigger trg_search_documents_safety_gated before insert or update on search_documents
 for each row execute function set_search_document_safety_gated();
create function search_documents_index_landmarks(p_id uuid default null) returns void language sql as $$
 insert into search_documents(doc_id,entity_type,entity_id,title)
 select 'landmark:'||id,'landmark',id,name from landmarks where p_id is null or id=p_id
 on conflict(entity_type,entity_id) do update set title=excluded.title;
$$;
create function search_documents_index_marketplace(p_id uuid default null) returns void language sql as $$
 insert into search_documents(doc_id,entity_type,entity_id,title)
 select 'marketplace:'||id,'marketplace',id,title from marketplace_listings
 where content_rating in ('sfw','suggestive') and (p_id is null or id=p_id)
 on conflict(entity_type,entity_id) do update set title=excluded.title;
$$;
insert into hotels(name,slug) values('Public hotel','hotel');
insert into hotels(name,slug,archived_at) values('Archived','archived',now());
insert into hotels(name,slug,duplicate_of_id) values('Duplicate','duplicate',gen_random_uuid());
insert into hotels(name,slug,safety_gated) values('Gated hotel','gated-hotel',true);
insert into festivals(name,slug) values('Public festival','festival');
insert into festivals(name,slug,listed) values('Unlisted','unlisted',false);
insert into festivals(name,slug,merged_into_id) values('Merged','merged',gen_random_uuid());
insert into festivals(name,slug,country_id) values('Gated festival','gated-festival',gen_random_uuid());
insert into cultural_nodes(name,slug,artifact_kind) values
 ('Freedom rings','freedom-rings','historic_symbol'),('Rainbow Pride Flag','rainbow-pride','flag'),
 ('App icon','app-icon','wayfinding_concept');
insert into cultural_nodes(name,slug,artifact_kind,sensitivity) values('Sensitive','sensitive','historic_symbol','adult');
insert into events(title,slug) values('Approved noindex','approved-noindex');
insert into events(title,slug,review_status) values('Rejected noindex','rejected-noindex','rejected');
insert into events(title,slug,status) values('Completed','completed','completed');
insert into marketplace_listings(title,content_rating) values('Product','sfw');
insert into landmarks(name) values('The Singing Fountain');
select search_documents_index_cultural_nodes();
truncate vector_calls;
