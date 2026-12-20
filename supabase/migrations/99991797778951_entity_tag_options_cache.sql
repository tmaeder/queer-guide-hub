-- entity_tag_options: serve the tag-filter options from a cache.
--
-- /venues calls `entity_tag_options('venue', null)` for its tag filters. The
-- function aggregates the tags of every visible venue (~31k rows, ~50k tag
-- pairs) on every call. PageSpeed (2026-12-20) and a headless reproduction both
-- got 500 `57014 canceling statement due to statement timeout`: the anon role's
-- limit is 3 s, and EXPLAIN ANALYZE as anon measured 7.8 s. Users saw no tag
-- filters at all.
--
-- The result depends only on the entity type and on whether the caller is
-- signed in (gated rows and sensitive tags), never on who the caller is. So it
-- is computed for each (entity type, signed in) pair by a cron and the public
-- function reads the cached rows. If the cache is missing or older than two
-- hours, the function computes live as before, so a stopped cron degrades to
-- today's behaviour instead of serving stale or empty filters forever.

create table if not exists api_private.entity_tag_options_cache (
  entity_type  text    not null,
  signed_in    boolean not null,
  slug         text    not null,
  name         text,
  facet        text,
  is_adult     boolean,
  entity_count bigint  not null,
  primary key (entity_type, signed_in, slug)
);

create table if not exists api_private.entity_tag_options_cache_state (
  entity_type  text        not null,
  signed_in    boolean     not null,
  refreshed_at timestamptz not null,
  primary key (entity_type, signed_in)
);

revoke all on api_private.entity_tag_options_cache, api_private.entity_tag_options_cache_state
  from public, anon, authenticated;

-- The original body, with `auth.uid() IS NOT NULL` replaced by p_signed_in and
-- without the facet filter and the LIMIT (both applied when reading).
create or replace function api_private.entity_tag_options_compute(p_entity_type text, p_signed_in boolean)
returns table(slug text, name text, facet text, is_adult boolean, entity_count bigint)
language sql
stable security definer
set search_path to ''
as $function$
 WITH visible AS MATERIALIZED (
   SELECT 'event' type,e.id,e.tags FROM public.events e WHERE p_entity_type='event' AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review')
     AND cardinality(e.tags)>0 AND coalesce(e.end_date,e.start_date)>=now() AND (e.safety_gated IS FALSE OR p_signed_in)
   UNION ALL
   SELECT 'venue',v.id,v.tags FROM public.venues v WHERE p_entity_type='venue' AND v.closed_at IS NULL AND v.duplicate_of_id IS NULL
     AND cardinality(v.tags)>0 AND v.review_status IS DISTINCT FROM 'archived' AND (v.category IS DISTINCT FROM 'cruising' OR p_signed_in) AND (v.safety_gated IS FALSE OR p_signed_in)
   UNION ALL
   SELECT 'organization',o.id,o.tags FROM public.organizations o WHERE p_entity_type='organization' AND o.status='active' AND o.duplicate_of_id IS NULL
     AND cardinality(o.tags)>0 AND (o.safety_gated IS FALSE OR p_signed_in)
 ), counts AS MATERIALIZED (
   SELECT s.slug,count(DISTINCT v.id) entity_count FROM visible v
   CROSS JOIN LATERAL unnest(v.tags) s(slug) GROUP BY s.slug
 )
 SELECT t.slug,t.name,public.entity_tag_facet(t.id),(t.is_adult AND NOT coalesce(k.public_without_18,false)),c.entity_count
 FROM counts c JOIN public.unified_tags t ON t.slug=c.slug AND t.status='active' AND t.merged_into_id IS NULL
 LEFT JOIN public.kink_filter_terms k ON k.tag_id=t.id AND k.enabled
 WHERE (t.is_sensitive IS NOT TRUE OR k.enabled OR p_signed_in);
$function$;

revoke all on function api_private.entity_tag_options_compute(text, boolean) from public, anon, authenticated;

create or replace function api_private.refresh_entity_tag_options_cache()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_type text;
  v_signed boolean;
  v_rows int;
  v_out jsonb := '{}'::jsonb;
begin
  foreach v_type in array array['venue','event','organization'] loop
    foreach v_signed in array array[false, true] loop
      delete from api_private.entity_tag_options_cache
       where entity_type = v_type and signed_in = v_signed;
      insert into api_private.entity_tag_options_cache
        (entity_type, signed_in, slug, name, facet, is_adult, entity_count)
      select v_type, v_signed, c.slug, c.name, c.facet, c.is_adult, c.entity_count
        from api_private.entity_tag_options_compute(v_type, v_signed) c;
      get diagnostics v_rows = row_count;
      insert into api_private.entity_tag_options_cache_state (entity_type, signed_in, refreshed_at)
      values (v_type, v_signed, now())
      on conflict (entity_type, signed_in) do update set refreshed_at = excluded.refreshed_at;
      v_out := v_out || jsonb_build_object(v_type || case when v_signed then ':signed_in' else ':anon' end, v_rows);
    end loop;
  end loop;
  return v_out;
end
$function$;

revoke all on function api_private.refresh_entity_tag_options_cache() from public, anon, authenticated;

-- Same signature, so existing grants and the public wrapper stay as they are.
create or replace function api_private.entity_tag_options(p_entity_type text, p_facet text default null::text)
returns table(slug text, name text, facet text, is_adult boolean, entity_count bigint)
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_signed boolean := auth.uid() is not null;
  v_fresh boolean;
begin
  select s.refreshed_at > now() - interval '2 hours'
    into v_fresh
    from api_private.entity_tag_options_cache_state s
   where s.entity_type = p_entity_type and s.signed_in = v_signed;

  if coalesce(v_fresh, false) then
    return query
      select c.slug, c.name, c.facet, c.is_adult, c.entity_count
        from api_private.entity_tag_options_cache c
       where c.entity_type = p_entity_type and c.signed_in = v_signed
         and (p_facet is null or c.facet = p_facet)
       order by c.entity_count desc, c.name
       limit 300;
  else
    return query
      select c.slug, c.name, c.facet, c.is_adult, c.entity_count
        from api_private.entity_tag_options_compute(p_entity_type, v_signed) c
       where (p_facet is null or c.facet = p_facet)
       order by c.entity_count desc, c.name
       limit 300;
  end if;
end
$function$;

-- Refresh twice an hour. Registered in admin_automations, the registry of record.
insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('entity_tag_options_cache', 'Tag filter options cache',
  'Recomputes the tag filter options (entity_tag_options) for venues, events and organizations, anonymous and signed-in (99991797778951).',
  'system', true, '{"type":"schedule"}', '[]',
  jsonb_build_object('type', 'cron', 'fn', 'api_private.refresh_entity_tag_options_cache',
    'command', 'set statement_timeout=''120s''; select api_private.refresh_entity_tag_options_cache();',
    'jobname', 'entity_tag_options_cache'),
  '7,37 * * * *')
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'entity_tag_options_cache') then
    perform cron.schedule('entity_tag_options_cache', '7,37 * * * *',
      $cmd$set statement_timeout='120s'; select api_private.refresh_entity_tag_options_cache();$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'entity_tag_options_cache' and active) then
    raise exception 'entity_tag_options_cache cron is not scheduled';
  end if;
  if has_function_privilege('anon', 'api_private.refresh_entity_tag_options_cache()', 'execute')
     or has_function_privilege('anon', 'api_private.entity_tag_options_compute(text, boolean)', 'execute') then
    raise exception 'cache maintenance functions must not be callable by anon';
  end if;
end
$verify$;
