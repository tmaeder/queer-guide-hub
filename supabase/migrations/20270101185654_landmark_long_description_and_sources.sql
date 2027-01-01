-- Landmark pages get a long text and a source list.
--
-- geo_places.description stays the short summary (meta description, cards).
-- geo_landmark_profiles.long_description holds the page body: paragraphs
-- separated by a blank line. geo_landmark_profiles.sources is a JSON array of
-- {title, url} objects; every url must be https. Tags already exist on the
-- profile (unified_tags slugs) and are only rendered now.
--
-- cms_landmarks gains both columns (appended, so CREATE OR REPLACE is legal;
-- security_invoker is restated because OR REPLACE resets it) and
-- cms_landmark_save accepts them.

alter table public.geo_landmark_profiles
  add column if not exists long_description text,
  add column if not exists sources jsonb not null default '[]'::jsonb;

create or replace function public.landmark_sources_valid(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'array'
     and not exists (
       select 1 from jsonb_array_elements(p) e
        where jsonb_typeof(e) <> 'object'
           or coalesce(e->>'url', '') !~ '^https://[^/[:space:]]+'
           or nullif(btrim(e->>'title'), '') is null);
$$;

do $$ begin
  alter table public.geo_landmark_profiles
    add constraint geo_landmark_profiles_sources_valid check (public.landmark_sources_valid(sources));
exception when duplicate_object then null; end $$;

create or replace view public.cms_landmarks with (security_invoker = true) as
 SELECT p.id,
    p.name,
    p.slug,
    p.description,
    p.image_url,
    p.curated_image_url,
    p.image_metadata,
    p.image_flagged,
    p.latitude,
    p.longitude,
    p.parent_id,
    p.parent_type,
    p.country_id,
    p.city_id,
    p.name_en,
    p.name_de,
    p.name_i18n,
    p.description_i18n,
    p.code,
    p.safety_gated,
    p.seo_indexable,
    p.data_source,
    p.last_refreshed_at,
    p.created_at,
    p.updated_at,
    l.landmark_kind,
    l.address,
    l.website,
    l.opening_hours,
    l.accessibility_notes,
    l.images,
    l.boundaries,
    l.tags,
    l.featured,
    l.needs_review,
    l.closure_status,
    l.closed_on,
    l.closed_on_precision,
    l.opened_on,
    l.opened_on_precision,
    l.closure_source,
    l.created_by,
    l.updated_by,
    l.long_description,
    l.sources
   FROM (geo_places p
     JOIN geo_landmark_profiles l ON ((l.place_id = p.id)))
  WHERE ((p.place_type = 'landmark'::text) AND (p.duplicate_of_id IS NULL));

CREATE OR REPLACE FUNCTION public.cms_landmark_save(p_id uuid, p_data jsonb, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS SETOF cms_landmarks
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_spine_keys constant text[] := array[
    'name', 'description', 'image_url', 'latitude', 'longitude', 'seo_indexable'
  ];
  v_profile_keys constant text[] := array[
    'landmark_kind', 'address', 'website', 'accessibility_notes', 'tags',
    'featured', 'needs_review', 'long_description', 'sources'
  ];
  -- The editor always sends updated_at; it is the concurrency token, not a field.
  v_ignored_keys constant text[] := array['updated_at'];
  v_unknown text[];
  v_current timestamptz;
  v_rows int;
begin
  if p_id is null then
    raise exception 'Landmarks are created under a city or village in /admin/geography'
      using errcode = '22023';
  end if;

  p_data := coalesce(p_data, '{}'::jsonb);

  select array_agg(k) into v_unknown
  from jsonb_object_keys(p_data) k
  where not (k = any (v_spine_keys || v_profile_keys || v_ignored_keys));
  if v_unknown is not null then
    raise exception 'Unknown landmark fields: %', array_to_string(v_unknown, ', ')
      using errcode = '22023';
  end if;

  select updated_at into v_current
  from public.geo_places
  where id = p_id and place_type = 'landmark'
  for update;
  if not found then
    raise exception 'No landmark with id %', p_id using errcode = 'P0002';
  end if;
  if p_expected_updated_at is not null and v_current is distinct from p_expected_updated_at then
    raise exception 'This landmark was changed by someone else. Reload before saving.'
      using errcode = 'PT409';
  end if;

  if p_data ?| v_profile_keys then
    update public.geo_landmark_profiles l set
      landmark_kind = case when p_data ? 'landmark_kind'
        then p_data->>'landmark_kind' else l.landmark_kind end,
      address = case when p_data ? 'address'
        then nullif(btrim(p_data->>'address'), '') else l.address end,
      website = case when p_data ? 'website'
        then nullif(btrim(p_data->>'website'), '') else l.website end,
      accessibility_notes = case when p_data ? 'accessibility_notes'
        then nullif(btrim(p_data->>'accessibility_notes'), '') else l.accessibility_notes end,
      tags = case when p_data ? 'tags'
        then coalesce(
          array(select jsonb_array_elements_text(
            case when jsonb_typeof(p_data->'tags') = 'array' then p_data->'tags' else '[]'::jsonb end)),
          '{}')
        else l.tags end,
      featured = case when p_data ? 'featured'
        then coalesce((p_data->>'featured')::boolean, false) else l.featured end,
      needs_review = case when p_data ? 'needs_review'
        then coalesce((p_data->>'needs_review')::boolean, false) else l.needs_review end,
      long_description = case when p_data ? 'long_description'
        then nullif(btrim(p_data->>'long_description'), '') else l.long_description end,
      sources = case when p_data ? 'sources'
        then case when jsonb_typeof(p_data->'sources') = 'array' then p_data->'sources' else '[]'::jsonb end
        else l.sources end,
      updated_by = auth.uid()
    where l.place_id = p_id;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      raise exception 'Landmark % has no profile row you can edit', p_id using errcode = '42501';
    end if;
  end if;

  -- Always touch the spine row: geo_places_derive() stamps updated_at, which
  -- is the concurrency token for both tables, and a profile-only edit must
  -- move it too.
  update public.geo_places g set
    name = case when p_data ? 'name'
      then coalesce(nullif(btrim(p_data->>'name'), ''), g.name) else g.name end,
    description = case when p_data ? 'description'
      then nullif(btrim(p_data->>'description'), '') else g.description end,
    image_url = case when p_data ? 'image_url'
      then nullif(btrim(p_data->>'image_url'), '') else g.image_url end,
    latitude = case when p_data ? 'latitude'
      then (p_data->>'latitude')::numeric else g.latitude end,
    longitude = case when p_data ? 'longitude'
      then (p_data->>'longitude')::numeric else g.longitude end,
    seo_indexable = case when p_data ? 'seo_indexable'
      then coalesce((p_data->>'seo_indexable')::boolean, g.seo_indexable) else g.seo_indexable end
  where g.id = p_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'Landmark % could not be updated', p_id using errcode = '42501';
  end if;

  return query select * from public.cms_landmarks where id = p_id;
end;
$function$;

-- Postconditions: the view kept security_invoker, and both columns exist.
do $verify$ begin
  if not exists (select 1 from pg_class where oid = 'public.cms_landmarks'::regclass
                  and 'security_invoker=true' = any (reloptions)) then
    raise exception 'P1 failed: cms_landmarks lost security_invoker';
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'cms_landmarks'
         and column_name in ('long_description', 'sources')) <> 2 then
    raise exception 'P2 failed: cms_landmarks lacks the new columns';
  end if;
end $verify$;
